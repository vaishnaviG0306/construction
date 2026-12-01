import { createDatabase } from './db.ts';
import { seedDatabase } from './seed.ts';

const db = createDatabase();
seedDatabase(db);
console.log('FleetBridge database seeded successfully.');
