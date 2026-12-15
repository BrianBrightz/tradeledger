import { supabase } from "./supabase.js";

// Email/password authentication for TradeLedger.
// This module does not read, change, or upload local trading records.

export async function getCurrentUser() {
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  return data.session?.user ?? null;
}

export async function signUpWithEmail(email, password) {
  const redirectTo = new URL("./", window.location.href).href;
  const { data, error } = await supabase.auth.signUp({
    email: String(email).trim(),
    password,
    options: { emailRedirectTo: redirectTo }
  });
  if (error) throw error;
  return data;
}

export async function signInWithEmail(email, password) {
  const { data, error } = await supabase.auth.signInWithPassword({
    email: String(email).trim(),
    password
  });
  if (error) throw error;
  return data;
}

export async function signOutUser() {
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
}

export function watchAuthState(callback) {
  const { data } = supabase.auth.onAuthStateChange((_event, session) => {
    callback(session?.user ?? null);
  });
  return data.subscription;
}
