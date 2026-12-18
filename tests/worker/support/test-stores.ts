import { useTestStaffStore } from '../../../admin/worker/store.ts';
import { useTestStore } from '../../../worker/store.ts';
import { MockStaffStore } from './mock-staff-store.ts';

/**
 * The Worker tests run on an in-memory copy of the data instead of Supabase. One store per
 * test file (Vitest loads modules afresh for each file), shared by the public and admin
 * Workers, the way both share the one database live. Import this before any request.
 */
export const testStore = new MockStaffStore();
useTestStore(testStore);
useTestStaffStore(testStore);
