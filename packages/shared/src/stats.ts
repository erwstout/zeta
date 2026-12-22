/** What I logged on one game in one month. */
export interface GameMonth {
  entryId: number;
  /** YYYY-MM. */
  month: string;
  minutes: number;
  sessions: number;
  /** Sessions logged without a time. They count in `sessions`, not in `minutes`. */
  untimed: number;
}

/** The play log added up, for the Stats page. Earlier playtime has no date, so it isn't in here. */
export interface PlaytimeStats {
  months: GameMonth[];
  /** Different days played, per year. A day with two games is one day. */
  days: { year: number; days: number }[];
}
