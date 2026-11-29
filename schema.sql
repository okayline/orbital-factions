-- The one table: which faction holds each satellite. No player is stored.
-- sat: the satellite's NORAD catalog number. faction: 0 Red, 1 Blue, 2 Green. at: when it last changed hands (ms).
CREATE TABLE IF NOT EXISTS paint (
  sat INTEGER PRIMARY KEY,
  faction INTEGER NOT NULL CHECK (faction BETWEEN 0 AND 2),
  at INTEGER NOT NULL
);
