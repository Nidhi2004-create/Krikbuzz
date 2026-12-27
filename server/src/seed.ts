import bcrypt from 'bcryptjs';
import { DEMO_MATCH_ID, type TeamInfo } from '@krikbuzz/shared';
import { config } from './config.js';
import { col, connectDb, closeDb, logger } from './db.js';

export const DEMO_TEAM_DETAILS: [TeamInfo, TeamInfo] = [
  {
    shortCode: 'DEC',
    name: 'Deccan Hawks',
    color: '#1E4D6B',
    players: [
      { name: 'Arjun Kulkarni', role: 'batter', isCaptain: true },
      { name: 'Rohan Deshmukh', role: 'batter' },
      { name: 'Vikram Nair', role: 'batter', isWicketkeeper: true },
      { name: 'Kabir Malhotra', role: 'all-rounder' },
      { name: 'Devansh Joshi', role: 'batter' },
      { name: 'Samarth Rao', role: 'all-rounder' },
      { name: 'Pranav Iyer', role: 'all-rounder' },
      { name: 'Harish Menon', role: 'bowler' },
      { name: 'Nikhil Sawant', role: 'bowler' },
      { name: 'Tanmay Gokhale', role: 'bowler' },
      { name: 'Rahul Shetty', role: 'bowler' },
    ],
  },
  {
    shortCode: 'MAL',
    name: 'Malabar Waves',
    color: '#6B3A2A',
    players: [
      { name: 'Siddharth Verma', role: 'batter', isCaptain: true },
      { name: 'Anirudh Bhat', role: 'batter' },
      { name: 'Karthik Pillai', role: 'batter', isWicketkeeper: true },
      { name: 'Aditya Kapoor', role: 'all-rounder' },
      { name: 'Varun Chatterjee', role: 'batter' },
      { name: 'Manav Bansal', role: 'all-rounder' },
      { name: 'Deepak Tiwari', role: 'all-rounder' },
      { name: 'Ishaan Sen', role: 'bowler' },
      { name: 'Kunal Ghosh', role: 'bowler' },
      { name: 'Raghav Sethi', role: 'bowler' },
      { name: 'Omar Qureshi', role: 'bowler' },
    ],
  },
];

export const DEMO_MATCH_META = {
  title: 'Coastal Shield · Match 4',
  venue: 'Harbourfront Ground, Kochi',
  toss: 'Deccan Hawks won the toss and chose to bat',
  teams: ['DEC', 'MAL'] as [string, string],
  teamDetails: DEMO_TEAM_DETAILS,
};

export async function seedDatabase(): Promise<void> {
  const users = col('users');
  const existingAdmin = await users.findOne({ email: config.adminEmail });
  if (!existingAdmin) {
    const passwordHash = await bcrypt.hash(config.adminPassword, 10);
    await users.insertOne({
      email: config.adminEmail,
      passwordHash,
      name: config.adminName,
      role: 'admin',
      createdAt: new Date(),
    });
    logger.info({ email: config.adminEmail }, 'Seeded admin user');
  }

  const matches = col('matches');
  const existingDemo = await matches.findOne({ _id: DEMO_MATCH_ID as unknown as any });
  if (!existingDemo) {
    await matches.insertOne({
      _id: DEMO_MATCH_ID as unknown as any,
      ...DEMO_MATCH_META,
      status: 'live',
      cycle: 1,
      currentInnings: 1,
      lastSeq: 0,
      updatedAt: new Date(),
    });
    logger.info('Seeded demo match with fictional teams and squads');
  } else {
    // Ensure existing demo match has fictional squads, venue, and toss stored in DB
    await matches.updateOne(
      { _id: DEMO_MATCH_ID as unknown as any },
      {
        $set: {
          ...DEMO_MATCH_META,
          status: 'live',
          updatedAt: new Date(),
        },
      }
    );
    logger.info('Updated demo match metadata and fictional squads');
  }
}

if (process.argv[1] && process.argv[1].endsWith('seed.ts')) {
  connectDb()
    .then(() => seedDatabase())
    .then(() => closeDb())
    .catch((err) => {
      logger.error(err, 'Seed failed');
      process.exit(1);
    });
}
