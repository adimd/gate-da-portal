# GATE DA Portal

A practice and progress-tracking site for GATE Data Science & AI (DA). It's set up for two students, Amudhan and Niranjan, plus a teacher login.

- **Tests in the GATE exam interface**: an instructions page, the timer, section tabs and the question palette with GATE's five statuses. It has Save & Next, Mark for Review & Next and Clear Response buttons, an on-screen keypad for NAT answers, a scientific calculator and the submit summary. GATE marking applies: −1/3 or −2/3 for a wrong MCQ, no negative marks for MSQ or NAT.
- **Kinds of test**
  - Full GATE mock: real-paper pattern, 65 questions, 100 marks, 180 minutes. General Aptitude (10 MCQs, 15 marks) comes first, then 25 one-mark and 30 two-mark DA questions, with marks per section as in the 2024 and 2026 papers.
  - Topic test: any mix of subtopics, with Auto / Mixed / 1-mark / 2-mark difficulty.
  - Mistakes retest: questions whose most recent answer was wrong.
  - Teacher-set test: both students get the same questions.
  - Adaptive practice: one question at a time with the solution straight after.
- **Ability tracking**: every answer updates an ability estimate overall, per section, per subtopic and per concept (an Elo/Rasch-style model; see `js/ability.js`). The dashboard shows:
  - a projected GATE score out of 85
  - a level for each section and subtopic
  - the weakest concepts
  - accuracy and projected score after each test, so improvement is visible
- **Time and behaviour tracking**: for every question the portal stores the seconds spent, how many times it was opened, the first answer saved, whether the answer was changed, and whether it was left marked for review.
- **Written feedback**: after every test, and across all tests on the dashboard, the portal writes notes such as:
  - pace against GATE's 1.8 minutes per mark
  - marks lost to negative marking
  - time sinks and rushed mistakes
  - answers changed from right to wrong
  - questions left marked or never opened
  - near-miss NAT values and MSQ options missed or added
  - topics to revise, with a Practise button for each
  The teacher sees the same notes and a "habits compared" table for both students.
- **Picking questions**: unseen questions come first, the same concept isn't repeated within a test, and adaptive practice targets roughly a 60% chance of success in the student's weakest areas.
- **Teacher pages**:
  - both students side by side
  - every test and its question-by-question review
  - setting tests for both students
  - adding questions by form or CSV
  - turning bad questions off
  - student reports ("Report a problem")
  - CSV export of every answer

No build step. Plain HTML, CSS and JavaScript modules. Chart.js and supabase-js are in `vendor/`, so nothing loads from a CDN.

## Try it first (demo mode, 1 minute)

With `SUPABASE_URL` left empty in `js/config.js`, the portal runs in **demo mode** and saves only in the current browser.

```bash
cd gate-da-portal
python3 -m http.server 8000
# open http://localhost:8000
```

Demo PINs: Amudhan `111111`, Niranjan `222222`, Teacher `999999`.
(Opening `index.html` by double-clicking does not work. Browsers block modules from `file://`, so serve the folder as above or use the VS Code "Live Server" extension.)

## Set up for real use

### 1. Create the Supabase database (about 5 minutes, free tier)

1. Sign in at https://supabase.com and click **New project**. Pick any name and password, and the region nearest you (e.g. Mumbai).
2. Open **SQL Editor → New query**, paste all of `supabase/schema.sql`, and click **Run**.
3. Open **Authentication → Sign In / Providers**:
   - Keep **Email** enabled.
   - Turn **off** "Allow new users to sign up", so nobody else can create an account.
   - Turn **off** "Confirm email".
4. Open **Authentication → Users → Add user → Create new user** three times, ticking **Auto Confirm User** each time:

   | Email | Password (= their PIN, at least 6 digits) |
   |---|---|
   | `amudhan@gate-da.portal` | a 6-digit PIN for Amudhan |
   | `niranjan@gate-da.portal` | a 6-digit PIN for Niranjan |
   | `teacher@gate-da.portal` | your own PIN |

   The emails are only used as login names. Nothing is ever sent to them.
5. Back in the **SQL Editor**, run this to attach names and roles:

   ```sql
   insert into public.profiles (user_id, display_name, role)
   select id, 'Amudhan', 'student' from auth.users where email = 'amudhan@gate-da.portal'
   union all
   select id, 'Niranjan', 'student' from auth.users where email = 'niranjan@gate-da.portal'
   union all
   select id, 'Teacher', 'teacher' from auth.users where email = 'teacher@gate-da.portal'
   on conflict (user_id) do update set display_name = excluded.display_name, role = excluded.role;
   ```
   (If you ran an older copy of `schema.sql`, run the current one again: it adds the time/behaviour columns and changes nothing else.)
6. Open **Project Settings → API Keys**. Copy the **Publishable key** (`sb_publishable_…`; older projects call it the `anon` key) and, from **Project Settings → Data API** (or the Connect button), the **Project URL**, into `js/config.js`:

   ```js
   SUPABASE_URL: "https://xxxxxxxx.supabase.co",
   SUPABASE_ANON_KEY: "sb_publishable_...",
   ```

   Never use the secret / service_role key here. The publishable key is safe to publish. Row-level security in `schema.sql` means each student can read only their own answers, and only the teacher can see both or change questions.

To change a PIN later, use **Authentication → Users → (user) → Reset password**, or **Send password recovery**. A student's PIN is their password.

### 2. Publish on GitHub Pages

```bash
git init
git add .
git commit -m "GATE DA portal"
git branch -M main
git remote add origin https://github.com/<you>/gate-da-portal.git
git push -u origin main
```

Then on GitHub go to **Settings → Pages → Build and deployment → Source: Deploy from a branch → main / (root) → Save**. The site appears at `https://<you>.github.io/gate-da-portal/` within a minute or two.

Note: on a free GitHub account, Pages needs a **public** repository, and anyone with the link can read `data/questions.json`, answers included. Logins still keep each student's results private. If you want the questions hidden too, use a private repo with GitHub Pro, or host on Netlify or Cloudflare Pages with access protection.

## Changing the questions

There are two ways, and both can be used together:

**A. In the portal (teacher → Questions)**: add one question with the form, or upload a CSV with the spreadsheet's columns. These are stored in Supabase and are live straight away. From the same page you can also search any question and **turn it off**, for example when a student reports a wrong key.

**B. In the spreadsheet (best for bulk edits)**: edit `tools/GATE DA Question Bank.xlsx` (or download the Sheet as .xlsx), then rebuild the bank file:

```bash
pip install openpyxl
python tools/xlsx_to_json.py "tools/GATE DA Question Bank.xlsx"
git commit -am "Update questions" && git push
```

The script checks every row (types, marks, answer format, duplicate IDs) and writes nothing if a row is wrong. Answer formats:

- MCQ: `B`
- MSQ: `A;C`
- NAT: `12`, or a range such as `0.62 to 0.64`

Leave the ID blank and one is generated.

**General Aptitude**: 918 GA questions in nine subtopics (GA01–GA09) modelled on the GA questions of the 2024 and 2026 papers: analogies and vocabulary, grammar, logical inference, number puzzles and series, arithmetic and finance, counting and probability, puzzles and arrangements, spatial reasoning and geometry, and data interpretation. They are mostly MCQ, as in the real paper. Puzzles whose real versions need a figure (assembling pieces, folding a net) are given in words, because the bank has no images.

Keep question IDs stable: past answers are linked to them. To retire a question, turn it off instead of deleting it.

## How the ability model works (short version)

- Each question has a difficulty from its marks and type: 2-mark is harder than 1-mark, and MSQ/NAT are harder than MCQ because guessing doesn't help.
- Each student has an ability number overall, per section and per subtopic. After an answer it moves by *(result − predicted chance)*. A surprise moves it a lot, and the steps get smaller as more evidence comes in. A subtopic with few answers borrows from its section.
- MCQ guessing (25%) is built into the predicted chance. Unattempted questions don't count.
- **Projected GATE score** is the expected marks out of 85 on a real-pattern paper at the current ability, assuming the student skips MCQs they'd more likely get wrong.
- Levels: Weak < −0.5 ≤ Developing < 0.4 ≤ Good < 1.2 ≤ Strong. "Not enough data" is shown below 4 answers.

Everything is recomputed from the stored answers each time, so the model can be changed later in `js/ability.js` without losing history.

## Files

```
index.html            the single page
css/app.css           portal styles
css/exam.css          GATE exam-screen styles
js/config.js          ← your Supabase URL/key and the user list
js/db.js              storage (Supabase or demo localStorage), offline retry queue
js/bank.js            loads questions, scoring, mock blueprint
js/ability.js         ability model and projected score
js/generator.js       builds mocks, topic tests, mistakes tests, adaptive picks
js/exam.js            the GATE-style exam screen
js/calc.js            on-screen scientific calculator
js/student.js         student pages
js/teacher.js         teacher pages
js/insights.js        time metrics and written feedback
js/shared.js          dashboard, results/review, shared pieces
js/app.js             sign-in and routing
data/questions.json   the question bank (generated from the spreadsheet)
data/pyq.json         index of real 2024/2026 DA questions with official links
supabase/schema.sql   database tables and security rules
tools/xlsx_to_json.py spreadsheet → questions.json
```

**Saving**: a finished test is saved when it is submitted. If the internet drops, it is kept on the device and uploaded at the next sign-in. A test in progress survives a page refresh, and the timer keeps running, as in the real exam.
