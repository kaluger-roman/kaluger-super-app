# Production на Asus

Восстановление после потери VPS выполняется отдельно от разработки на Mac.
Публичные адреса: [приложение](https://tutor.kaluger.ru) и
[лендинг](https://teacher.kaluger.ru). Приватный доступ через LAN/Tailscale сохранён.

## Размещение и секреты

- Сервер: Asus, SSH `roman-kaluger@100.67.75.106`.
- Отдельный каталог: `~/super-app-production`, Docker-проект `super-app-production`.
- Конфигурация: `docker-compose.production.yml`, `infra/production/`,
  `frontend/nginx.production.conf`.
- Приватные файлы: `.production/{compose,backend,db}.env`, права `600`, каталог `700`.
  Они не входят в Git, Docker build context или PR. `backend.env`/`db.env` используют
  Compose `format: raw`: значения записаны без кавычек, `$` в bcrypt не интерполируется.
- База: PostgreSQL 16, named volume `super-app-production_db-data`. Порт не опубликован.
  Роль приложения `roman-kaluger` не имеет superuser/createdb/createrole.
- Новые бэкапы: `.production/backups/`; оригинальный recovery-дамп:
  `.production/recovery/`. Исходное хранилище `~/prod-backups` сохраняется.
- Хостовый Caddy: `.production/edge/`, Compose `super-app-production-edge`.
  Директории `caddy/{app,global,sites}` содержат локальные настройки. Админский
  сокет доступен только внутри контейнера. Сборки лендинга находятся в `landing/`.
- JWT-секреты production отделены от dev. Email/admin-конфигурация перенесена из
  сохранённого `.env` на Asus без вывода значений в логи. Сохранённая VAPID-пара
  не прошла криптографическую проверку: для нового адреса создана новая согласованная
  пара, push нужно включить заново. Пароли пользователей восстанавливаются из БД.
  Старые JWT-сессии после смены ключей требуют входа заново.

Разработка и тесты выполняются только на Mac с отдельными тестовыми БД. Не запускайте
QA stack, seed, Prisma reset или автотесты против этого production-хранилища.

## Точка восстановления

Выбран `backup-2026-11-01T22-00-00-043Z.sql.gz` — **02.11.2026, 01:00 МСК**.
SHA-256: `bd37ad0599cc4b5478253a0c41ada7a06cc44b9482630a536f784b87cc15f327`.
`gzip -t` и SQL-восстановление одной транзакцией завершены успешно. Сразу после
восстановления: 4 users, 31 students, 1494 lessons, 44 записи Prisma migrations.
Данные после времени дампа отсутствуют. Метаданные и приватный restore log находятся
в `.production/restore-metadata.json` и `.production/restore.log` на сервере.

## Сеть

`compose.env` задаёт `PROD_LAN_IP`, `PROD_TAILSCALE_IP`, `PROD_PORT` (8080) и
`PROD_PROXY_IP`; значения IP и порта записываются без кавычек. Web публикуется
на loopback и двух указанных приватных IP.
Backend не публикуется; data network с PostgreSQL — `internal`.

У Huawei WiFi AX2 WAN `85.172.107.143`, зарезервированный LAN-IP Asus `192.168.3.89`.
Публичные A-записи приложения и лендинга указывают на WAN. Роутер передаёт TCP
80 и 443 на эти же порты Asus, где Caddy отвечает по имени из запроса, оформляет
и обновляет HTTPS-сертификаты и передаёт приложение на `127.0.0.1:8080`.

Приватный HTTPS доступен через Tailscale Serve. Прямые HTTP-порты оставлены
для диагностики внутри LAN и tailnet:

- LAN: `http://192.168.3.89:8080` (адрес выдаёт DHCP, после смены обновите compose.env).
- Tailscale: `http://100.67.75.106:8080`.
- [Приватный HTTPS Asus](https://roman-kaluger.tail76e67c.ts.net) через Tailscale Serve.

Для входа, камеры, микрофона и service worker используйте HTTPS.

При проверке на Mac другой VPN направлял `192.168.3.89` в `utun105`, вызывая
`ERR_EMPTY_RESPONSE`. Прямой Wi-Fi-запрос через `en0` получил HTTP 200. Если LAN URL
не открывается, проверьте локальный VPN/разрешение доступа к LAN; используйте приватный
HTTPS через Tailscale. Серверные порты при этом исправны.

На машине оставался exit node потерянного VPS. Для восстановления внешнего доступа
и делегирования управления Tailscale владельцу машины:

```bash
sudo tailscale set --exit-node= --operator=roman-kaluger
```

После разрешения Serve владельцем tailnet:

```bash
tailscale serve --bg --https=443 http://127.0.0.1:8080
tailscale serve status
```

Funnel **не включать**. Адрес `*.ts.net` доступен только участникам tailnet.
`FRONTEND_URL` в backend.env должен совпадать с каноническим HTTPS URL: он используется
в письмах и приглашениях. nginx доверяет forwarded IP только локальному Docker gateway
(`PROD_PROXY_IP`); наружу в backend передаётся один проверенный IP, включая WebSocket.
Узнать gateway после создания app network:

```bash
docker network inspect super-app-production_app --format '{{(index .IPAM.Config 0).Gateway}}'
```

## Запуск и обслуживание

На сервере определите функцию для команд из production-каталога:

```bash
cd ~/super-app-production
dc() { docker compose --env-file .production/compose.env -f docker-compose.production.yml "$@"; }
dc config -q
dc ps
dc logs --tail 50 backend
```

`config -q` проверяет структуру без вывода секретов. Не публикуйте вывод полного
`docker compose config`, `docker inspect` или env-файлов. Логи контейнеров ограничены
3 файлами по 10 МБ. Все сервисы имеют `restart: unless-stopped`; Docker должен
автоматически запускаться на машине.

### Деплой из GitHub

Запуск **Deploy on Asus** в GitHub Actions собирает backend, web и лендинг.
После успешной сборки GitHub запускает задачу выкладки в окружении `production`.
Asus каждые пять минут проверяет запуск через API GitHub, сверяет его SHA с
текущей вершиной `main` и забирает релиз. Установленный скрипт опроса ищет задачу
по точному имени `Deploy on home`.

Файлы `scripts/production/{poll-deploy,deploy-release,github-deploy}.sh` устанавливаются в
`.production/deploy/`. Лог опроса и выкладки — `.production/deploy/deploy.log`.
Релизы хранятся в `.production/deploy/releases`; `active` указывает на release с
используемой конфигурацией и `.release.env` с тегами образов. При ручном обслуживании
развёрнутого релиза добавляйте `--env-file <release>/.release.env` после `compose.env`
и передавайте файл Compose из активного релиза. Теги образов содержат SHA релиза.
Публичная метка относится к приложению и лендингу. Caddy, TURN и установленные
cron-скрипты обновляются отдельной эксплуатационной командой.

Перед переключением скрипт проверяет новый env, сохраняет `pg_dump` и оставляет
контейнер и volume БД на месте. Старые web/backend останавливаются заранее только
при новых миграциях. Статус GitHub обновляется, когда проверены публичная ревизия,
health и лендинг. Чтобы повторить неудавшуюся выкладку, запустите **Deploy on Asus**
для `main` в Actions заново. Ошибку схемы разбирайте по указанному логу. Автоматический
откат сервисов допускается, когда состояние миграций не изменилось. Файл
`.production/deploy/cutover` показывает незавершённое переключение; в этом
состоянии опрос ожидает допущенный релиз для продолжения выкладки. Если GitHub
уже завершил прерванную попытку, запустите **Deploy on Asus** для `main` вручную.

Ручной запуск из исходного каталога оставлен для первичного восстановления.
Перед применением проверенной версии сделайте бэкап и сохраните `.production/`:

```bash
dc build
dc run --rm --no-deps backend node dist/scripts/checkEnv.js
dc stop web backend
dc run --rm --no-deps backend node node_modules/prisma/build/index.js migrate deploy
dc up -d --wait --wait-timeout 120
curl -fsS http://127.0.0.1:8080/health
```

Применение миграций — отдельная явная команда. Startup их не запускает. Для отката
проверьте совместимость схемы; обратное восстановление требует отдельной новой БД
из сохранённого дампа. Никогда не используйте `down -v`: это удалит production-данные.

Одноразовый операционный бэкап без изменения данных приложения:

```bash
umask 077
BACKUP_FILE=".production/backups/backup-$(date -u +%Y-%m-%dT%H-%M-%S)Z.sql.gz"
set -o pipefail
dc exec -T db pg_dump -U postgres -d tutor_app | gzip > "$BACKUP_FILE.tmp" &&
  gzip -t "$BACKUP_FILE.tmp" && mv "$BACKUP_FILE.tmp" "$BACKUP_FILE"
```

При ненулевом статусе остановите обновление; итоговый файл не создаётся после
неуспешного `pg_dump`. Неполный `.tmp` не считается резервной копией.

При восстановлении сначала проверяйте архив, копируйте его в `.production/recovery`,
восстанавливайте только в пустую отдельную БД с `psql -v ON_ERROR_STOP=1 --single-transaction`.
До импорта создайте роль приложения `roman-kaluger` с парольной конфигурацией из
восстановленного `backend.env`. SQL-дамп содержит владельцев объектов и использует
эту роль. Сверьте агрегаты до запуска приложения.

### Внешнее резервирование

`prepare-offsite.sh` на Asus берёт свежий `pg_dump` и соединяет его с `backend.env`,
`db.env` и `compose.env` в tar-поток через `age`. В Caddy попадает только шифротекст.
Файл выдаётся по HTTPS с учётной записью `backup`. После загрузки GitHub
скачивает артефакт обратно, сравнивает байты и отправляет его SHA-256 через
отдельную учётную запись `backup_receipt`. Пароли хранятся в секретах закрытого
`kaluger-super-app-backups`, хеши в `caddy/app/offsite.caddy`.

Три раза в сутки GitHub сохраняет артефакт `production.age` на 90 дней. У Asus
есть только открытый ключ age, а закрытый `identity.age` и проверенный бинарник
age хранятся на Mac в `~/.local/share/kaluger-super-app-backups/`. При восстановлении скачайте
артефакт на доверенный компьютер и проверьте его ключом перед извлечением:

```bash
backup_home=~/.local/share/kaluger-super-app-backups
"$backup_home/bin/age" -d -i "$backup_home/identity.age" production.age | tar -tf -
```

Подтверждение GitHub связывает шифротекст с SHA-256 исходного дампа и обновляет
дату внешней копии в админке. Один раз в сутки Asus сверяет тот же дамп и
восстанавливает его во временный PostgreSQL без сети и с хранилищем в памяти.
`check-offsite.sh` пишет результат в `.offsite-restore-check.json`.
Приложение использует его для алертов об ошибке и просрочке проверки.
Закрытый ключ age для восстановления внешней копии остаётся на Mac.
В приложении включены дампы с интервалом около семи часов. Для внешней копии
нужен дамп моложе суток; при его отсутствии workflow завершится ошибкой.

### TURN

TURN использует `turn.tutor.kaluger.ru` с A-записью на WAN роутера и отдельный
сертификат из Caddy. Конфигурация в `.production/turn/`, Compose
`super-app-production-turn`. Роутер передаёт на Asus TCP/UDP 3478, TCP 5349 и
UDP 49160–49175. Этот диапазон рассчитан на небольшой параллельный трафик.
`refresh-turn-cert.sh` копирует только сертификат и ключ TURN и перезапускает
контейнер при смене сертификата. `TURN_URL` в `backend.env` задаёт все три транспорта,
`TURN_SECRET` совпадает с `static-auth-secret`. До внешней проверки реле эти
переменные не добавляются в backend.

#### Ёмкость реле

В [шаблоне coturn](../../infra/production/turnserver.conf.template)
`max-bps=1048576` даёт около 8,4 Мбит/с на TURN-сессию в каждом направлении.
Это исходный лимит для проверки качества видео и демонстрации экрана. Чтобы
подобрать значение, измерьте пиковую скорость одной сессии на тестовом реле
в каждом направлении и заложите запас на служебный трафик.

Шаблон задаёт `user-quota=8`, `total-quota=16` и 16 UDP-портов для реле.
`bps-capacity=0` отключает резервирование полосы под каждую аллокацию.
`max-bps` ограничивает скорость отдельной TURN-сессии.

При сборе ICE-кандидатов браузер может открыть аллокации на UDP, TCP и TLS
для нескольких сетевых интерфейсов или до объединения аудио и видео.
Один проверенный старт потребовал шесть отдельных аллокаций у вызывающего
и три у принимающего участника. При изменении общей квоты сверяйте её с
количеством UDP-портов реле, проброшенных на роутере.

#### Диагностика квот

Код `486` в ответе на `ALLOCATE` означает отказ по квоте. Его видно в выводе
`turnutils_uclient` при проверке с действующими временными учётными данными
на том же транспорте. Чтобы выяснить, какой лимит сработал, проверьте журнал
coturn за время запроса. Строка с результатом `ALLOCATE` появляется при
включённом `verbose`.
[Исходники coturn 4.19.2](https://github.com/coturn/coturn/blob/4.19.2/src/server/ns_turn_server.c#L3950-L3958)

Если `verbose` был включён, из корня каталога стека проверьте последние 10 минут.

```bash
docker compose --project-directory .production/turn logs --since 10m turn \
  | grep 'ALLOCATE processed, error 486'
```

- `Allocation Quota Reached` — проверьте число активных аллокаций у участника
  (`user-quota`) и в целом (`total-quota`).
- `Allocation Bandwidth Quota Reached` — проверьте резерв полосы `bps-capacity`.

#### Мониторинг TURN

В «Админ-панель» → «Обзор» маршрут считается известным, если браузер хотя бы
раз определил выбранную ICE-пару. Если хотя бы на одном замере звонок шёл через
TURN, он попадает в долю TURN среди звонков с известным маршрутом. Один звонок
может попасть в счётчик нескольких протоколов при смене пути или при разных
протоколах у участников. Протокол определяет браузер со своей стороны реле.

Средний битрейт взвешен по длительности замеров, пик берётся по самому
быстрому измеренному интервалу. Входящая и исходящая скорости показаны со
стороны измерявшего браузера. Это полезный трафик ICE-пары. Для сопоставления
рядом показан `max-bps` coturn, переведённый из Б/с в Мбит/с на направление.
Звонки без пары или достаточно долгого замера учитываются в охвате отдельно.

«Квота аллокаций TURN» срабатывает на отказ `486` или при использовании
более 70% общей квоты. «Высокая загрузка сетевого канала сервера» срабатывает,
если средний входящий или исходящий трафик сетевого интерфейса Asus за
несколько минут превышает 70% заданной ёмкости соответствующего направления.
В «Обзоре» рядом со средней скоростью показана настроенная ёмкость.
Счётчики интерфейса включают трафик других сервисов Asus.

Чтобы подключить состояние самого coturn, добавьте в используемый
`.production/turn/turnserver.conf` следующие строки и перезапустите TURN
в согласованное окно обслуживания.

```ini
prometheus
prometheus-address=127.0.0.1
prometheus-port=9641
verbose
```

Coturn использует сеть хоста. Проверьте, что `9641/tcp` слушает только
`127.0.0.1`, а `curl --fail http://127.0.0.1:9641/metrics` возвращает
объявление `turn_total_allocations` типа `gauge`. Конфигурация экспортёра
и расширение журнала нужны только при подключённом сборщике.

Установите [сборщик](../../scripts/production/collect-turn-status.py) из
активного релиза на хосте с Python 3.10 или новее. Из корня стека
подготовьте отдельный каталог для снимков.

```bash
sudo install -d -o root -g root -m 0755 /var/lib/super-app
sudo install -d -o root -g 1000 -m 2750 /var/lib/super-app/turn-monitoring
sudo install -D -o root -g root -m 0755 \
  .production/deploy/active/scripts/production/collect-turn-status.py \
  /usr/local/lib/super-app/collect-turn-status.py
```

Подключите каталог только для чтения через вложенное bind-монтирование.
Во время настройки стека при остановленном backend создайте точку монтирования
в постоянном каталоге бэкапов. Используйте абсолютный путь из
`realpath -e .production/backups` в записи `/etc/fstab`.

```fstab
/var/lib/super-app/turn-monitoring /absolute/runtime/backups/.turn-monitoring none bind,ro 0 0
```

Смонтируйте каталог командой `sudo mount /absolute/runtime/backups/.turn-monitoring`.
`findmnt --mountpoint /absolute/runtime/backups/.turn-monitoring` должен показывать
`ro`. Docker включает вложенное монтирование при каждом создании backend.
Релизы монтируют один и тот же постоянный каталог бэкапов.
[Вложенные монтирования Docker](https://docs.docker.com/engine/storage/bind-mounts/#recursive-mounts)

Сохраните запуск одной итерации как `collect-super-app-turn-status`.
Укажите абсолютный путь к каталогу стека.

```bash
#!/usr/bin/env bash
set -euo pipefail
cd /absolute/path/to/super-app-production
umask 077
snapshot="$(mktemp "${TMPDIR:-/tmp}/turn-monitoring-log.XXXXXX")"
trap 'rm -f -- "$snapshot"' EXIT

log_start_args=()
if turn="$(timeout 5s docker compose --project-directory .production/turn ps -q turn)" &&
    [ -n "$turn" ] &&
    started_at="$(timeout 5s docker inspect --format '{{.State.StartedAt}}' "$turn")" &&
    timeout 5s docker logs --timestamps --tail=4000 "$turn" >"$snapshot" 2>&1 &&
    [ "$started_at" = "$(timeout 5s docker inspect --format '{{.State.StartedAt}}' "$turn")" ]; then
  log_start_args=(--coturn-started-at "$started_at")
else
  : >"$snapshot"
fi

python3 /usr/local/lib/super-app/collect-turn-status.py \
  --config .production/turn/turnserver.conf \
  --log-file "$snapshot" \
  "${log_start_args[@]}" \
  --link-interface wlp2s0 \
  --link-rx-capacity-bps 5000000 \
  --link-tx-capacity-bps 7000000 \
  --output /var/lib/super-app/turn-monitoring/status.json
```

Укажите интерфейс, через который Asus выходит в интернет, и доступную скорость
на приём и передачу в бит/с с запасом по результатам замера. В примере указан
Wi-Fi-интерфейс Asus и бюджеты 5 и 7 Мбит/с. Первые замеры появятся примерно
через три минуты. Перезагрузка Asus, сброс счётчика или перерыв между
замерами дольше 90 секунд начинают новое окно.

Установите обёртку с владельцем `root` для запуска из системного cron.

```bash
sudo install -o root -g root -m 0755 collect-super-app-turn-status /usr/local/sbin/collect-super-app-turn-status
```

Проверьте один запуск и добавьте расписание в `/etc/cron.d/super-app-turn-status`.

```cron
* * * * * root flock -n /run/lock/super-app-turn-status /usr/local/sbin/collect-super-app-turn-status
```

Задайте `TURN_STATUS_FILE=/app/backups/.turn-monitoring/status.json`
в `.production/backend.env` и пересоздайте backend после подключения
монтирования. Сборщик атомарно обновляет снимок по исходному пути на хосте.
Группа backend (`1000` в production-образе) читает JSON через отдельное
монтирование. Проверьте появление показаний в «Обзоре».

При обновлении настроенного стека сначала дождитесь выкладки приложения с
раздельными проверками. Установите новый сборщик и обновите обёртку.
Дождитесь показаний нагрузки в «Обзоре». Сохраните копию действующего
`turnserver.conf`. При нуле активных аллокаций примените `user-quota=8` и
`bps-capacity=0`, затем перезапустите контейнер TURN.
Проверьте доступность метрик, а при тестовом звонке сверяйте количество
аллокаций, отказы и загрузку интерфейса.

Пустой gauge с объявлением означает ноль аллокаций. Если экспортёр недоступен,
число активных аллокаций неизвестно. Весь снимок становится недоступен через
три минуты. Число
отказов показывает, сколько `486` за последние 20 минут зафиксировано в
журнале. Для подтверждения нуля нужны непрерывная работа coturn с подробным
журналом в течение окна и свежий хвост журнала с более ранней записью.
Лимиты и режим журнала учитываются, если файл конфигурации предшествует
подтверждённому запуску coturn. После изменения файла примените конфигурацию
перезапуском. Неполный или устаревший
снимок без подтверждённых отказов оставляет значение неизвестным. При потере
источника алерт ждёт следующей полноценной проверки. Для отсутствующих в
читаемой конфигурации `total-quota`, `max-bps` и `bps-capacity` действуют
штатные нулевые значения. [Пример конфигурации coturn 4.19.2](https://github.com/coturn/coturn/blob/4.19.2/examples/etc/turnserver.conf)

Каждые 15 минут приложение проверяет загрузку и отказы. Алерт открывается,
когда зафиксирован `486` или число активных аллокаций превышает 70% общей
квоты либо `floor(bps-capacity / max-bps)`. Для шаблона это более 70% от
16 общих аллокаций или от 8 полных резервов полосы. Короткие пики нагрузки
между проверками видны по журналу, если coturn успел отклонить аллокацию.

## Выполненная проверка — 04.11.2026

- Production build frontend/backend завершён; deploy env валиден, все 44 миграции
  применены, pending/failed migrations отсутствуют. PostgreSQL и `pg_dump` — 16.15.
- Три сервиса healthy до и после перезапуска; агрегаты остались 4 / 31 / 1494.
- Проверены HTTP 200 по LAN (прямой Wi-Fi), Tailscale IP и HTTPS; в браузере HTTPS
  открывает страницу входа. Админский read-only API вернул агрегаты с валидным
  короткоживущим серверным токеном; запрос без токена получил 401.
- `/ws` и `/ws/student` через HTTPS дают upgrade 101 и закрывают соединение без
  токена кодом 1008. Реальные пользовательские сессии для проверки не использовались.
- Поддельный `X-Forwarded-For` не заменяет реальный IP клиента через LAN/Serve.
  Проверены закрытые DB/backend-порты и отсутствие Funnel.
- Новый `backup-2026-11-04T20-18-27-647Z.sql.gz` создан через сервис приложения и
  прошёл `gzip -t`. Recovery-архив сохранён отдельно.
- По явному разрешению владельца остановлены 20 старых dev/QA-контейнеров без удаления
  томов, отключены две cron-задачи потерянного VPS. Список контейнеров и исходный
  crontab сохранены приватно в `.production/`.
- Scripts-проверки на Mac: 195 passed, 145 Linux-only skipped. Полные app suites
  локально не запускались: код приложения не менялся. Реальная production-БД не
  использовалась для тестов; проверки выше — операционная проверка восстановления.

Отправка писем, доставка push и реальные видеозвонки в этом восстановлении не проверялись.

## Эксплуатационные зависимости

- Docker Compose 2.30+ для `env_file.format: raw`, Docker Buildx, Git, Python 3 и
  GNU Bash утилиты на Asus. Mac остаётся машиной разработки.
- Работа почты зависит от действующего Resend-ключа. Push после восстановления
  подписывается новой VAPID-парой.
- Ранее использованные VPS-процедуры сохранены в `turn-relay.md` и `offsite-backups.md`
  как история исходного развёртывания.
