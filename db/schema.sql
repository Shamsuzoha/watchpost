-- Loaded once by Postgres on first start (mounted into /docker-entrypoint-initdb.d).

CREATE TABLE monitors (
  id            serial PRIMARY KEY,
  slug          text NOT NULL UNIQUE,
  name          text NOT NULL,
  url           text NOT NULL,
  grp           text NOT NULL DEFAULT 'Services',
  interval_s    integer NOT NULL DEFAULT 60,
  active        boolean NOT NULL DEFAULT true,
  position      integer NOT NULL DEFAULT 0,
  status        text NOT NULL DEFAULT 'unknown',
  fails         integer NOT NULL DEFAULT 0,
  last_checked  timestamptz,
  last_latency  integer
);

-- One row per check. Pruned after RAW_RETENTION_DAYS; long history lives in `daily`.
CREATE TABLE checks (
  id          bigserial PRIMARY KEY,
  monitor_id  integer NOT NULL REFERENCES monitors (id) ON DELETE CASCADE,
  ts          timestamptz NOT NULL DEFAULT now(),
  ok          boolean NOT NULL,
  code        integer,
  latency_ms  integer,
  error       text
);
CREATE INDEX checks_monitor_ts ON checks (monitor_id, ts DESC);

-- One row per monitor per day, updated on every check. This is what the 90-day bars read.
CREATE TABLE daily (
  monitor_id   integer NOT NULL REFERENCES monitors (id) ON DELETE CASCADE,
  day          date NOT NULL,
  total        integer NOT NULL DEFAULT 0,
  up           integer NOT NULL DEFAULT 0,
  latency_sum  bigint NOT NULL DEFAULT 0,
  PRIMARY KEY (monitor_id, day)
);

CREATE TABLE incidents (
  id          serial PRIMARY KEY,
  monitor_id  integer NOT NULL REFERENCES monitors (id) ON DELETE CASCADE,
  started_at  timestamptz NOT NULL DEFAULT now(),
  ended_at    timestamptz,
  cause       text
);
CREATE INDEX incidents_started ON incidents (started_at DESC);
