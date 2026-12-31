CREATE TABLE pms2_ledger_pages (
  room TEXT NOT NULL,
  digest TEXT NOT NULL,
  payload TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  PRIMARY KEY (room,digest),
  FOREIGN KEY (room) REFERENCES pms2_demo_rooms (id)
);
--> statement-breakpoint
CREATE TABLE pms2_ledger_heads (
  room TEXT PRIMARY KEY NOT NULL,
  revision INTEGER NOT NULL,
  manifest TEXT NOT NULL,
  previous TEXT,
  FOREIGN KEY (room) REFERENCES pms2_demo_rooms (id)
);
