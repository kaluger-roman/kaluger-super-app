const SHELL_DB = "postgresql://shell@localhost:5432/shell_db";
const ENV_FILE_DB = "postgresql://file@localhost:5432/tutor_test";
const BRANCH_DB = "postgresql://dev:dev@localhost:15433/tutor_app_test";

// Re-run Jest's setup with or without a simulated .env.test file.
const loadTestEnv = (envFile: Record<string, string> | null = { DATABASE_URL: ENV_FILE_DB }) => {
  jest.isolateModules(() => {
    jest.doMock("fs", () => ({ ...jest.requireActual("fs"), existsSync: () => envFile !== null }));
    jest.doMock("dotenv", () => ({
      config: jest.fn(({ override }: { override?: boolean } = {}) => {
        for (const [name, value] of Object.entries(envFile ?? {})) {
          if (override || process.env[name] === undefined) process.env[name] = value;
        }
      }),
    }));
    jest.requireActual("./loadTestEnv");
  });
};

describe("loadTestEnv", () => {
  const originalDatabaseUrl = process.env.DATABASE_URL;
  const originalTestDatabaseUrl = process.env.TEST_DATABASE_URL;
  const originalFrontendUrl = process.env.FRONTEND_URL;

  const restore = (name: string, value: string | undefined) => {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  };

  beforeEach(() => {
    process.env.DATABASE_URL = SHELL_DB;
    delete process.env.TEST_DATABASE_URL;
    delete process.env.FRONTEND_URL;
  });

  afterEach(() => {
    restore("DATABASE_URL", originalDatabaseUrl);
    restore("TEST_DATABASE_URL", originalTestDatabaseUrl);
    restore("FRONTEND_URL", originalFrontendUrl);
  });

  it("should take DATABASE_URL from .env.test over the shell", () => {
    loadTestEnv();

    expect(process.env.DATABASE_URL).toBe(ENV_FILE_DB);
  });

  it("should keep the branch database from TEST_DATABASE_URL when .env.test exists", () => {
    process.env.TEST_DATABASE_URL = BRANCH_DB;

    loadTestEnv();

    expect(process.env.DATABASE_URL).toBe(BRANCH_DB);
  });

  it("provides a loopback URL when no frontend URL is configured", () => {
    loadTestEnv(null);

    expect(process.env.FRONTEND_URL).toBe("http://localhost:3000");
  });

  it("preserves a frontend URL from the shell", () => {
    process.env.FRONTEND_URL = "http://localhost:3200";

    loadTestEnv(null);

    expect(process.env.FRONTEND_URL).toBe("http://localhost:3200");
  });

  it("preserves a frontend URL from .env.test", () => {
    process.env.FRONTEND_URL = "http://localhost:3200";

    loadTestEnv({ FRONTEND_URL: "https://frontend.example.test" });

    expect(process.env.FRONTEND_URL).toBe("https://frontend.example.test");
  });
});
