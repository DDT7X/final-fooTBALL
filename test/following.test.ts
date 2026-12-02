import assert from 'node:assert/strict';
import test from 'node:test';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  fetchFollowedTeamsForUser,
  persistTeamFollowForUser,
  userStorageKey,
} from '../src/lib/following.js';

interface StoredRow {
  user_id: string;
  team_id: number;
}

function createInMemorySupabase(): SupabaseClient {
  const rows: StoredRow[] = [];

  return {
    from(table: string) {
      assert.equal(table, 'user_followed_teams');
      return {
        select(_columns: string) {
          return {
            async eq(col: string, val: string) {
              assert.equal(col, 'user_id');
              return {
                data: rows.filter((r) => r.user_id === val).map((r) => ({ team_id: r.team_id })),
                error: null,
              };
            },
          };
        },
        async upsert(row: StoredRow) {
          const exists = rows.some((r) => r.user_id === row.user_id && r.team_id === row.team_id);
          if (!exists) rows.push({ user_id: row.user_id, team_id: row.team_id });
          return { error: null };
        },
        delete() {
          let filterUser = '';
          return {
            eq(col: string, val: string | number) {
              if (col === 'user_id') {
                filterUser = String(val);
                return this;
              }
              assert.equal(col, 'team_id');
              const idx = rows.findIndex((r) => r.user_id === filterUser && r.team_id === Number(val));
              if (idx >= 0) rows.splice(idx, 1);
              return Promise.resolve({ error: null });
            },
          };
        },
      };
    },
  } as unknown as SupabaseClient;
}

test('favourite teams are strictly isolated per user_id across accounts', async () => {
  const supabase = createInMemorySupabase();
  const user1Id = 'user-uuid-1111';
  const user2Id = 'user-uuid-2222';

  // User 1 signs in and follows Arsenal (359) and Liverpool (364)
  await persistTeamFollowForUser(supabase, user1Id, 359, true);
  await persistTeamFollowForUser(supabase, user1Id, 364, true);

  // User 2 signs in and follows Chelsea (363)
  await persistTeamFollowForUser(supabase, user2Id, 363, true);

  // Verify User 1 sees ONLY [359, 364] and User 2 sees ONLY [363]
  const user1Teams = await fetchFollowedTeamsForUser(supabase, user1Id);
  const user2Teams = await fetchFollowedTeamsForUser(supabase, user2Id);

  assert.equal(user1Teams.error, null);
  assert.equal(user2Teams.error, null);
  assert.deepEqual(user1Teams.ids, [359, 364]);
  assert.deepEqual(user2Teams.ids, [363]);

  // User 1 unfollows 359; User 2's list remains untouched
  await persistTeamFollowForUser(supabase, user1Id, 359, false);
  const user1After = await fetchFollowedTeamsForUser(supabase, user1Id);
  const user2After = await fetchFollowedTeamsForUser(supabase, user2Id);

  assert.deepEqual(user1After.ids, [364]);
  assert.deepEqual(user2After.ids, [363]);
});

test('userStorageKey creates distinct keys per user_id', () => {
  assert.notEqual(userStorageKey('user-a'), userStorageKey('user-b'));
  assert.ok(userStorageKey('user-a').endsWith('user-a'));
});
