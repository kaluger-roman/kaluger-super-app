#!/usr/bin/env python3
"""Publish a small aggregate snapshot of a local coturn instance."""

from __future__ import annotations

import argparse
import http.client
import json
import os
import re
import stat
import tempfile
from datetime import datetime, timedelta, timezone
from pathlib import Path

MAX_METRICS_BYTES = 64 * 1024
MAX_CONFIG_BYTES = 64 * 1024
MAX_LOG_BYTES = 2 * 1024 * 1024
MAX_SAFE_INTEGER = 2**53 - 1
REJECTION_WINDOW = timedelta(minutes=20)
MAX_LOG_SNAPSHOT_AGE = timedelta(minutes=3)
ALLOCATION_GAUGE = "turn_total_allocations"
ALLOCATION_SAMPLE = re.compile(
    r"^turn_total_allocations(\{[^}]*\})?\s+(\d+)(?:\.0+)?(?:\s+\d+)?$"
)
LOG_TIMESTAMP = re.compile(
    r"^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,9}))?(Z|[+-]\d{2}:?\d{2})\s+"
)
REJECTION = re.compile(
    r"^(?:\S+\s+)?(?:INFO|WARNING|ERROR) realm <[^>]*> user <[^>]*>: "
    r"incoming packet ALLOCATE processed, error 486: Allocation (?:Bandwidth )?Quota Reached\b"
)
CONFIG_FIELDS = {
    "total-quota": "totalQuota",
    "max-bps": "maxBps",
    "bps-capacity": "bpsCapacity",
}
ENABLED_FLAGS = {"", "true", "1", "yes", "on"}


def parse_count(value: str) -> int | None:
    if not value.isascii() or not value.isdecimal() or len(value) > 16:
        return None
    count = int(value)
    return count if count <= MAX_SAFE_INTEGER else None


def parse_allocation_gauge(payload: bytes) -> int | None:
    gauge_found = False
    series = {}
    for line in payload.decode("utf-8").splitlines():
        if line == f"# TYPE {ALLOCATION_GAUGE} gauge":
            gauge_found = True
        if not re.match(r"^turn_total_allocations(?:\{|\s|$)", line):
            continue
        sample = ALLOCATION_SAMPLE.fullmatch(line)
        if not sample:
            return None
        labels, raw_count = sample.groups()
        count = parse_count(raw_count)
        if count is None or labels in series:
            return None
        series[labels] = count
    allocations = sum(series.values())
    return allocations if gauge_found and allocations <= MAX_SAFE_INTEGER else None


def fetch_allocations(port: int) -> int | None:
    connection = http.client.HTTPConnection("127.0.0.1", port, timeout=2)
    try:
        connection.request("GET", "/metrics")
        with connection.getresponse() as response:
            if response.status != 200:
                return None
            payload = response.read(MAX_METRICS_BYTES + 1)
            if len(payload) > MAX_METRICS_BYTES:
                return None
            return parse_allocation_gauge(payload)
    except (OSError, http.client.HTTPException, UnicodeDecodeError):
        return None
    finally:
        connection.close()


def open_regular_file(path: Path):
    source = os.fdopen(os.open(path, os.O_RDONLY | os.O_NONBLOCK), "rb")
    if stat.S_ISREG(os.fstat(source.fileno()).st_mode):
        return source
    source.close()
    raise OSError("Expected a regular file")


def read_configuration(path: Path | None, started_at: datetime | None) -> tuple[dict, bool]:
    settings = None
    if path and started_at:
        try:
            with open_regular_file(path) as source:
                payload = source.read(MAX_CONFIG_BYTES + 1)
                modified_at = os.fstat(source.fileno()).st_mtime
            if modified_at <= started_at.timestamp() and len(payload) <= MAX_CONFIG_BYTES:
                lines = payload.decode("utf-8").splitlines()
                settings = {}
                for line in lines:
                    key, *values = re.split(r"[ \t=]+", line.partition("#")[0].strip(), maxsplit=1)
                    if key in {"verbose", "Verbose"} or key in CONFIG_FIELDS:
                        value = values[0] if values else ""
                        value = value[1:].removesuffix('"') if value.startswith('"') else value
                        if key != "Verbose" or value.lower() in ENABLED_FLAGS:
                            settings[key] = value
        except (OSError, UnicodeDecodeError):
            pass

    if settings is None:
        return dict.fromkeys(CONFIG_FIELDS.values()), False
    limits = {field: parse_count(settings.get(key, "0")) for key, field in CONFIG_FIELDS.items()}
    verbose = "Verbose" in settings or settings.get("verbose", "false").lower() in ENABLED_FLAGS
    return limits, verbose


def read_log_tail(path: Path) -> tuple[bytes, float] | None:
    with open_regular_file(path) as source:
        start = os.fstat(source.fileno())
        offset = max(0, start.st_size - MAX_LOG_BYTES)
        starts_midline = False
        if offset > 0:
            source.seek(offset - 1)
            starts_midline = source.read(1) != b"\n"
        source.seek(offset)
        payload = source.read(start.st_size - offset)
        current = path.stat()
        if (start.st_dev, start.st_ino) != (current.st_dev, current.st_ino):
            return None
        if len(payload) != start.st_size - offset or current.st_size < start.st_size:
            return None
        if starts_midline:
            payload = payload.partition(b"\n")[2]
        return payload, start.st_mtime


def parse_log_timestamp(line: str) -> tuple[datetime, str] | None:
    match = LOG_TIMESTAMP.match(line)
    if not match:
        return None
    seconds, fraction, zone = match.groups()
    fraction = (fraction or "").ljust(6, "0")[:6]
    if zone == "Z":
        zone = "+00:00"
    elif len(zone) == 5:
        zone = f"{zone[:3]}:{zone[3:]}"
    try:
        timestamp = datetime.fromisoformat(f"{seconds}.{fraction}{zone}")
    except ValueError:
        return None
    return timestamp, line[match.end():]


def parse_started_at(value: str) -> datetime:
    parsed = parse_log_timestamp(value + " ")
    if not parsed:
        raise argparse.ArgumentTypeError("ожидается время в формате RFC 3339")
    return parsed[0]


def count_rejections(
    path: Path | None, now: datetime, verbose: bool, verbose_started_at: datetime | None
) -> int | None:
    if not path:
        return None
    try:
        snapshot = read_log_tail(path)
    except OSError:
        return None
    if snapshot is None:
        return None
    payload, captured_at = snapshot
    if not payload:
        return None

    cutoff = now - REJECTION_WINDOW
    lines = payload.split(b"\n")
    complete = lines[-1] == b""
    covers_start = False
    rejected = 0
    for line in lines[:-1]:
        parsed = parse_log_timestamp(line.decode("utf-8", errors="replace"))
        if not parsed:
            complete = False
            continue
        timestamp, message = parsed
        if timestamp > now:
            continue
        if timestamp <= cutoff:
            covers_start = True
        if timestamp >= cutoff and REJECTION.match(message):
            rejected += 1
    if rejected > 0:
        return rejected
    # A fresh snapshot can cover a silent window if its bounded tail still shows an older entry.
    snapshot_age = now - datetime.fromtimestamp(captured_at, tz=timezone.utc)
    if (
        verbose and verbose_started_at is not None and verbose_started_at <= cutoff
        and complete and covers_start and timedelta(0) <= snapshot_age <= MAX_LOG_SNAPSHOT_AGE
    ):
        return 0
    return None


def write_status(path: Path, snapshot: dict) -> None:
    fd, temporary = tempfile.mkstemp(prefix=".turn-status-", dir=path.parent)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as output:
            os.fchmod(output.fileno(), 0o640)
            json.dump(snapshot, output, separators=(",", ":"))
            output.write("\n")
            output.flush()
            os.fsync(output.fileno())
        os.replace(temporary, path)
    finally:
        Path(temporary).unlink(missing_ok=True)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--metrics-port", type=int, default=9641)
    parser.add_argument("--config", type=Path)
    parser.add_argument("--log-file", type=Path)
    parser.add_argument("--coturn-started-at", type=parse_started_at)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    if not 1 <= args.metrics_port <= 65_535:
        parser.error("--metrics-port должен быть в диапазоне от 1 до 65535")

    allocations = fetch_allocations(args.metrics_port)
    limits, verbose = read_configuration(args.config, args.coturn_started_at)
    now = datetime.now(timezone.utc)
    write_status(args.output, {
        "version": 1,
        "collectedAt": now.isoformat(timespec="milliseconds").replace("+00:00", "Z"),
        "activeAllocations": allocations,
        **limits,
        "rejectedAllocations486": count_rejections(
            args.log_file, now, verbose, args.coturn_started_at
        ),
    })


if __name__ == "__main__":
    main()
