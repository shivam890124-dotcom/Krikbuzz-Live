import {
  boolean,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull().unique(),
  displayName: text('display_name').notNull(),
  passwordHash: text('password_hash'),
  role: text('role').notNull().default('fan'), // 'fan' | 'admin'
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const matches = pgTable('matches', {
  id: text('id').primaryKey(),
  title: text('title').notNull(),
  series: text('series').notNull().default('KrikBuzz Premier T20'),
  format: text('format').notNull().default('T20'),
  venue: text('venue').notNull(),
  teamA: text('team_a').notNull(),
  teamAShort: text('team_a_short').notNull(),
  teamB: text('team_b').notNull(),
  teamBShort: text('team_b_short').notNull(),
  oversLimit: integer('overs_limit').notNull().default(20),
  status: text('status').notNull().default('live'), // 'upcoming' | 'live' | 'completed'
  currentInnings: integer('current_innings').notNull().default(1),
  simulatorRunning: boolean('simulator_running').notNull().default(true),
  simulatorIntervalMs: integer('simulator_interval_ms').notNull().default(3000),
  tossInfo: text('toss_info').notNull().default(''),
  resultText: text('result_text'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const innings = pgTable(
  'innings',
  {
    id: serial('id').primaryKey(),
    matchId: text('match_id')
      .notNull()
      .references(() => matches.id, { onDelete: 'cascade' }),
    inningsNumber: integer('innings_number').notNull(),
    battingTeam: text('batting_team').notNull(),
    bowlingTeam: text('bowling_team').notNull(),
    totalRuns: integer('total_runs').notNull().default(0),
    wickets: integer('wickets').notNull().default(0),
    legalBalls: integer('legal_balls').notNull().default(0),
    extrasTotal: integer('extras_total').notNull().default(0),
    extrasWides: integer('extras_wides').notNull().default(0),
    extrasNoBalls: integer('extras_no_balls').notNull().default(0),
    extrasByes: integer('extras_byes').notNull().default(0),
    extrasLegByes: integer('extras_leg_byes').notNull().default(0),
    target: integer('target'),
    status: text('status').notNull().default('in_progress'), // 'in_progress' | 'completed'
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('innings_match_num_idx').on(table.matchId, table.inningsNumber)],
);

export const players = pgTable(
  'players',
  {
    id: serial('id').primaryKey(),
    matchId: text('match_id')
      .notNull()
      .references(() => matches.id, { onDelete: 'cascade' }),
    team: text('team').notNull(),
    name: text('name').notNull(),
    role: text('role').notNull(), // 'batter' | 'all-rounder' | 'bowler' | 'keeper'
    battingOrder: integer('batting_order').notNull(),
  },
  (table) => [uniqueIndex('players_match_team_name_idx').on(table.matchId, table.team, table.name)],
);

export const balls = pgTable(
  'balls',
  {
    id: serial('id').primaryKey(),
    matchId: text('match_id')
      .notNull()
      .references(() => matches.id, { onDelete: 'cascade' }),
    inningsNumber: integer('innings_number').notNull(),
    seq: integer('seq').notNull(),
    overNumber: integer('over_number').notNull(), // 0-indexed (0 = 1st over)
    ballInOver: integer('ball_in_over').notNull(), // 1..6 legal ball number within over
    legalBall: boolean('legal_ball').notNull(),
    batterName: text('batter_name').notNull(),
    nonStrikerName: text('non_striker_name').notNull(),
    bowlerName: text('bowler_name').notNull(),
    runsOffBat: integer('runs_off_bat').notNull().default(0),
    extras: integer('extras').notNull().default(0),
    extraType: text('extra_type'), // null | 'wide' | 'noball' | 'bye' | 'legbye'
    totalRuns: integer('total_runs').notNull().default(0),
    isWicket: boolean('is_wicket').notNull().default(false),
    wicketType: text('wicket_type'), // null | 'bowled' | 'caught' | 'lbw' | 'run out' | 'stumped'
    dismissedPlayer: text('dismissed_player'),
    isFour: boolean('is_four').notNull().default(false),
    isSix: boolean('is_six').notNull().default(false),
    eventLabel: text('event_label').notNull(), // '0','1','2','3','4','6','W','WD','NB','LB','B'
    commentary: text('commentary').notNull(),
    commentarySource: text('commentary_source').notNull().default('fallback'), // 'gemini' | 'fallback'
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('balls_match_seq_idx').on(table.matchId, table.seq)],
);

export const predictions = pgTable(
  'predictions',
  {
    id: serial('id').primaryKey(),
    matchId: text('match_id')
      .notNull()
      .references(() => matches.id, { onDelete: 'cascade' }),
    inningsNumber: integer('innings_number').notNull(),
    overNumber: integer('over_number').notNull(), // 0-indexed target over
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    userDisplayName: text('user_display_name').notNull(),
    bucket: text('bucket').notNull(), // '0-5' | '6-10' | '11+'
    status: text('status').notNull().default('open'), // 'open' | 'locked' | 'settled'
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('predictions_unique_user_over_idx').on(
      table.matchId,
      table.inningsNumber,
      table.overNumber,
      table.userId,
    ),
  ],
);

export const predictionResults = pgTable('prediction_results', {
  id: serial('id').primaryKey(),
  predictionId: integer('prediction_id')
    .notNull()
    .unique()
    .references(() => predictions.id, { onDelete: 'cascade' }),
  matchId: text('match_id')
    .notNull()
    .references(() => matches.id, { onDelete: 'cascade' }),
  inningsNumber: integer('innings_number').notNull(),
  overNumber: integer('over_number').notNull(),
  userId: integer('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  userDisplayName: text('user_display_name').notNull(),
  actualRuns: integer('actual_runs').notNull(),
  actualBucket: text('actual_bucket').notNull(),
  predictedBucket: text('predicted_bucket').notNull(),
  points: integer('points').notNull(),
  outcome: text('outcome').notNull(), // 'exact' | 'adjacent' | 'miss'
  settledAt: timestamp('settled_at').defaultNow().notNull(),
});

export const chatMessages = pgTable('chat_messages', {
  id: serial('id').primaryKey(),
  matchId: text('match_id')
    .notNull()
    .references(() => matches.id, { onDelete: 'cascade' }),
  userId: integer('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  userDisplayName: text('user_display_name').notNull(),
  userRole: text('user_role').notNull().default('fan'),
  message: text('message').notNull(),
  moderationStatus: text('moderation_status').notNull().default('approved'),
  moderationReason: text('moderation_reason'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const moderationEvents = pgTable('moderation_events', {
  id: serial('id').primaryKey(),
  matchId: text('match_id')
    .notNull()
    .references(() => matches.id, { onDelete: 'cascade' }),
  userId: integer('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  userDisplayName: text('user_display_name').notNull(),
  messagePreview: text('message_preview').notNull(),
  status: text('status').notNull(), // 'blocked' | 'flagged'
  reason: text('reason').notNull(),
  source: text('source').notNull(), // 'gemini' | 'rule_engine' | 'rate_limit'
  createdAt: timestamp('created_at').defaultNow().notNull(),
});
