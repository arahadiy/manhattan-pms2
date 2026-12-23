CREATE TABLE pms2_demo_rooms (
  id TEXT PRIMARY KEY NOT NULL,
  revision INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE pms2_demo_parts (
  room TEXT NOT NULL,
  idx INTEGER NOT NULL,
  value TEXT NOT NULL,
  PRIMARY KEY (room, idx),
  FOREIGN KEY (room) REFERENCES pms2_demo_rooms (id)
);
