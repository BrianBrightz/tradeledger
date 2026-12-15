
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = "https://tpkewvmvhyghcbhfaqor.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_imd_RjPI-yJ6bcPfPYmwJA_jnD8xwLB";

export const supabase = createClient(
  SUPABASE_URL,
  SUPABASE_PUBLISHABLE_KEY
);
