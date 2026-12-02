// Unit tests for auth helper functions
import assert from 'node:assert/strict';
import { doSignIn, doSignUp, doRequestPasswordReset, doUpdatePassword } from '../src/lib/auth';

// Simple mock Supabase client
function createMockSupabase(overrides = {}) {
  return {
    auth: {
      signInWithPassword: async ({ email, password }) => {
        if (email === 'user@example.com' && password === 'correct') {
          return { error: null };
        }
        return { error: { message: 'Invalid login credentials' } };
      },
      signUp: async ({ email, password, options }) => {
        if (email === 'exists@example.com') {
          return { data: {}, error: { message: 'User already registered' } };
        }
        return { data: { session: { user: { email } } }, error: null };
      },
      resetPasswordForEmail: async (email, _opts) => {
        if (email.endsWith('@example.com')) {
          return { error: null };
        }
        return { error: { message: 'Rate limit exceeded' } };
      },
      updateUser: async ({ password }) => {
        if (password.length >= 6) {
          return { error: null };
        }
        return { error: { message: 'Invalid password' } };
      },
      ...overrides.auth,
    },
    ...overrides,
  };
}

(async () => {
  // Sign‑in success
  const mock = createMockSupabase();
  const signInRes = await doSignIn(mock, 'user@example.com', 'correct');
  assert.deepEqual(signInRes, { error: null }, 'should sign in without error');

  // Sign‑in failure – friendly message
  const signInFail = await doSignIn(mock, 'user@example.com', 'wrong');
  assert.equal(signInFail.error, 'Incorrect email or password. Please check your credentials and try again.');

  // Sign‑up new user
  const signUpRes = await doSignUp(mock, 'new@example.com', 'pwd123', 'New User');
  assert.deepEqual(signUpRes, { error: null, needsEmailConfirmation: false }, 'new signup should succeed');

  // Sign‑up existing email – friendly error
  const signUpExist = await doSignUp(mock, 'exists@example.com', 'pwd123');
  assert.equal(signUpExist.error, 'An account with this email already exists. Try signing in instead.');

  // Password reset success
  const resetSuccess = await doRequestPasswordReset(mock, 'user@example.com');
  assert.deepEqual(resetSuccess, { error: null });

  // Password reset rate‑limit error – friendly message
  const resetFail = await doRequestPasswordReset(mock, 'spam@other.com');
  assert.equal(resetFail.error, 'Too many emails were sent recently. Please wait a few minutes and try again.');

  // Update password success
  const updSuccess = await doUpdatePassword(mock, 'newpass');
  assert.deepEqual(updSuccess, { error: null });

  // Update password error – friendly message
  const updFail = await doUpdatePassword(mock, 'short');
  assert.equal(updFail.error, 'Incorrect email or password. Please check your credentials and try again.' );
})();
