// Portal settings. This is the only file you need to edit after creating Supabase.
//
// Leave SUPABASE_URL empty to run in DEMO mode: everything is saved in this browser
// only (good for trying the portal). Fill both values to save to Supabase so the
// students' progress is kept across devices and visible to the teacher.
export const CONFIG = {
  SUPABASE_URL: "https://bctvqkmkmzebnmpftscw.supabase.co",
  SUPABASE_ANON_KEY: "sb_publishable_lIuTZvpdfFXRWSV0XQChPA_hC0_dI93",

  // Logins. Each person signs in with their name and a 6-digit PIN.
  // In Supabase, create users whose emails are  <login>@<EMAIL_DOMAIN>  and whose
  // password is their PIN. Roles come from the profiles table (see README).
  EMAIL_DOMAIN: "gate-da.portal",
  USERS: [
    { name: "Amudhan", login: "amudhan" },
    { name: "Niranjan", login: "niranjan" },
    { name: "Teacher", login: "teacher" },
  ],

  // DEMO mode only: PINs and roles used when Supabase is not configured.
  DEMO: {
    amudhan: { pin: "111111", role: "student" },
    niranjan: { pin: "222222", role: "student" },
    teacher: { pin: "999999", role: "teacher" },
  },

  EXAM_TITLE: "GATE 2027 · Data Science and Artificial Intelligence (DA)",
};