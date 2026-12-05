# Istiak Ads ERP — 2FA (Authenticator) পরিবর্তন ও recovery গাইড

যাচাইয়ের তারিখ: ৩ ডিসেম্বর ২০২৬। এই গাইডে কোনো password, code বা secret নেই।

## ০. আগে পড়ুন

### কোন তথ্য কতটা যাচাই করা

| Label | মানে |
| --- | --- |
| **[LIVE-UI]** | Screen ও button live site-এ আছে। ৩ ডিসেম্বর `https://team.istiakads.com`-এর ৪২৫টি page, script, style ও text file ২ ডিসেম্বরের release-এর সাথে হুবহু মিলেছে। Live site-এ sign in করে click করে দেখা হয়নি। |
| **[REPO]** | **শুধু repository থেকে যাচাই।** Server-এর নিয়ম (কোন code কখন বাতিল হয়, কে কাকে reset করতে পারে) ২ ডিসেম্বরের backend source থেকে নেওয়া। Live server-এ কোন backend code চলছে তা প্রমাণ করা যায়নি। বিনা-sign-in request-এ শুধু দেখা গেছে 2FA-র route গুলো আছে। |
| **[GOOGLE]** | Google Authenticator app-এর নিজের feature। ERP code থেকে যাচাই করা যায় না। |
| **[নেই]** | এই flow ERP-তে বা deployment document-এ পাওয়া যায়নি। |

২ ডিসেম্বরের backend source-এ 2FA-র ৩৫টি test এবং এই গাইডের জন্য ২টি অস্থায়ী test local computer-এ (SQLite) pass করেছে।

### পাঁচ বছরের reusable backup code **live নয়**

সেই release স্থগিত আছে। বর্তমান নিয়ম:

- Backup code মোট ৮টি। **প্রতিটি একবারই কাজ করে।** **[LIVE-UI]** **[REPO]**
- পাঁচ বছরের মেয়াদ বা একই code বারবার ব্যবহারের সুবিধা এখন নেই।
- `docs/deploy/backup-codes-release.md`-এর নতুন আচরণ ব্যবহারকারীদের জানাবেন না।

### দুটি জিনিস আলাদা

| জিনিস | কী কাজ |
| --- | --- |
| Authenticator-এর ৬ সংখ্যার code | Phone-এর app বানায়, প্রতি ৩০ সেকেন্ডে বদলায়। একই code দুইবার নেওয়া হয় না। |
| Backup code (`XXXX-XXXX`) | Phone না থাকলে ব্যবহার করেন। একবার ব্যবহার করলে শেষ। |

### সবচেয়ে জরুরি সতর্কতা

1. **Admin-এর 2FA ERP থেকে কেউ reset করতে পারে না** — অন্য Admin-ও না। (অংশ ৪ দেখুন।)
2. **Authenticator বদলাতে একটি অব্যবহৃত backup code লাগবেই।** পুরোনো Authenticator-এর code দিয়ে "Change authenticator" শুরু করা যায় না। **[LIVE-UI]**
3. Phone হারালে নতুন করে sign in করতে ১টি এবং Authenticator বদলাতে আরও ১টি, অর্থাৎ **কমপক্ষে ২টি** backup code লাগে।
4. তাই **সব সময় অন্তত ২টি অব্যবহৃত backup code রাখুন**, বিশেষ করে Admin।
5. নতুন ৮টি code দেখানোর screen-এ আগে save করুন। Save করার আগে refresh, close বা বাইরে click করবেন না। Code দ্বিতীয়বার দেখানো হয় না।

### Menu কোথায় [LIVE-UI]

| Role | পথ |
| --- | --- |
| Employee | Sidebar **Daily → My Profile**, অথবা উপরের ডান কোণের account menu → **My profile**। তারপর **2-step verification** card। |
| Admin | Sidebar **Support → Settings → Employee 2FA**, অথবা account menu → **Settings → Employee 2FA**। নিজের জন্য **Your authenticator app** সারি। |

Employee card-এ আছে **Change authenticator**, **Regenerate codes** এবং "{সংখ্যা} of 8 left"। Admin-এর নিজের জন্য আছে শুধু **Change authenticator**; **Regenerate codes নেই** এবং নিজের বাকি code-এর সংখ্যাও দেখানো হয় না।

Source: `frontend/src/components/shell/nav.ts:106,138-142`; `frontend/src/components/shell/topbar.tsx:160-174`; `frontend/src/features/me/profile-screen.tsx:285-331`†; `frontend/src/features/admin-c/settings/two-factor-page.tsx:67-73`†; `frontend/src/messages/en.json:722-725,1601-1604`†।

> **Line number সম্পর্কে:** সব line number ২ ডিসেম্বরের release অনুযায়ী। **†** চিহ্নিত file এখনকার working folder-এ আলাদা (স্থগিত পরিবর্তনের কারণে)। Release-এর file দেখতে: `git show 22d3878c:<file path>`। Backend file `release/backend.zip`-এও আছে।

---

## ১. শুধু phone বদলাচ্ছে, পুরোনো phone হাতে আছে

Authenticator entry নতুন phone-এ **সরালে** ERP-তে কিছু বদলায় না: secret একই থাকে, backup code অক্ষত থাকে, কেউ sign out হয় না। ERP পুরোনো QR বা setup key আবার দেখায় না — QR শুধু setup ধাপে পাওয়া যায়। **[REPO]** (`backend/accounts/views_2fa.py:120-142`†)

### ১ক. Google Account sync চালু আছে [GOOGLE]

- [ ] পুরোনো phone-এ Google Authenticator খুলে দেখুন কোন Google Account-এ code save হচ্ছে।
- [ ] "Istiak Ads" entry (আপনার ERP username-সহ) ওই account-এ আছে কি না দেখুন।
- [ ] নতুন phone-এ Google Authenticator install করে **একই** Google Account-এ sign in করুন।
- [ ] "Istiak Ads" entry আসার পর অংশ ৫-এর private window test করুন।
- [ ] Test সফল হওয়ার আগে পুরোনো phone থেকে কিছু মুছবেন না বা reset করবেন না।

### ১খ. Sync নেই — QR দিয়ে transfer [GOOGLE]

App version অনুযায়ী menu-র নাম একটু আলাদা হতে পারে ("Transfer accounts" বা "Transfer codes")।

- [ ] পুরোনো phone: Google Authenticator → menu → **Transfer accounts → Export accounts** → "Istiak Ads" বেছে QR তৈরি করুন।
- [ ] নতুন phone: Google Authenticator → menu → **Transfer accounts → Import accounts** → QR scan করুন।
- [ ] Export QR-এর screenshot নেবেন না, কাউকে পাঠাবেন না।
- [ ] অংশ ৫-এর test করুন, তারপর পুরোনো phone-এর entry মুছুন।

Google-এর নির্দেশনা: [Android](https://support.google.com/accounts/answer/1066447?hl=en&co=GENIE.Platform%3DAndroid) · [iPhone](https://support.google.com/accounts/answer/1066447?hl=en&co=GENIE.Platform%3DiOS)

> Transfer বা sync করলে **পুরোনো phone-এর code-ও কাজ করতে থাকে**। Phone বিক্রি করলে, দিয়ে দিলে বা হারিয়ে গেলে শুধু transfer যথেষ্ট নয় — অংশ ২-এর "Change authenticator" করুন; তাতে নতুন secret তৈরি হয়।

### Employee ও Admin

| Role | কী করবেন |
| --- | --- |
| Employee | ১ক বা ১খ। Transfer না হলে অংশ ২ (Employee)। |
| Admin | ১ক বা ১খ। Transfer না হলে অংশ ২ (Admin)। পুরোনো phone reset করার **আগে** নতুন phone-এ sign in প্রমাণ করুন — Admin-এর কোনো reset পথ নেই। |

---

## ২. শুধু Authenticator app বদলাচ্ছে

এক app থেকে অন্য app-এ import হবে কি না তা **নতুন app-এর ওপর নির্ভর করে**। Google-এর export QR সব app পড়তে পারে, এমন ধরে নেবেন না। **[GOOGLE]** নিশ্চিত পথ হলো ERP থেকে নতুন setup QR নেওয়া।

ERP **self-service replacement support করে** — **Change authenticator**। **[LIVE-UI]** **[REPO]**

### "Change authenticator"-এর ধাপ

| ধাপ | Screen-এ যা করবেন | এই মুহূর্তে কী বদলায় |
| --- | --- | --- |
| ১ | **Change authenticator** → **Backup code** ঘরে একটি অব্যবহৃত code → **Continue**। Password বা পুরোনো app-এর code চায় না। | শুধু ওই backup code খরচ হয়। পুরোনো app ও বাকি code চালু থাকে। |
| ২ | নতুন app-এ QR scan করুন (বা **Can't scan? Enter this setup key**) → **6-digit code**-এ **নতুন app-এর** code → **Confirm new authenticator**। | পুরোনো app-এর secret বাতিল। পুরোনো সব backup code বাতিল। ৮টি নতুন code তৈরি। অন্য সব device sign out; বর্তমান window থাকে। |
| ৩ | **Copy all** বা **Download .txt** → **I've saved my backup codes in a safe place** tick → **Done**। | Session আবার স্বাভাবিক হয়। "Authenticator changed" দেখায়। |

Source: `frontend/src/features/auth/change-authenticator.tsx:84-178`; `frontend/src/features/auth/change-authenticator-flow.ts:6-39`†; `frontend/src/features/auth/two-factor-setup.tsx:74-146`; `frontend/src/features/auth/backup-codes.tsx:54-124`; `backend/accounts/views_2fa.py:145-171,302-355`†; `backend/accounts/twofactor.py:84-132,176-201`†; test `backend/tests/test_change_authenticator.py:33-72`†।

### মাঝপথে থেমে গেলে [REPO]

- ধাপ ১-এ **Cancel** চাপলে (Continue-এর আগে) কিছুই খরচ হয় না।
- Continue-এর পর বন্ধ করলে: ব্যবহৃত code ফেরত আসে না, কিন্তু পুরোনো app কাজ করে। Window আপনাকে **Turn on 2-step verification** page-এ নিতে পারে, যেখানে back বা log out button নেই। সেখানেই নতুন app দিয়ে শেষ করুন, অথবা ১০ মিনিট পরে আবার sign in করুন।
- ধাপ ৩-এ code save না করে বন্ধ বা refresh করলে নতুন code আর দেখা যাবে না এবং পুরোনোগুলো আগেই বাতিল। ১০ মিনিট পরে **নতুন app** দিয়ে sign in করুন। Employee এরপর **Regenerate codes** করতে পারেন। **Admin পারেন না** — তাঁর হাতে কোনো backup code থাকবে না।

Source: `frontend/src/features/auth/change-authenticator.tsx:31-36`; `frontend/src/lib/auth/guard.ts:21-26,48-62`; `backend/accounts/authentication.py:14,32-42,68-70`; `backend/accounts/views_2fa.py:179-186`†।

### ২ — Employee checklist

- [ ] **My Profile → 2-step verification**-এ বাকি code দেখুন।
- [ ] অন্তত ১টি অব্যবহৃত code হাতে থাকলে উপরের ধাপ ১–৩ করুন।
- [ ] হাতে code নেই কিন্তু পুরোনো app আছে: চলমান break থাকলে বন্ধ করুন → **Regenerate codes** → **Confirm it's you**-তে **Your password** ও **6-digit authenticator code** → **Regenerate** → ৮টি code save → **I saved them**। এতে পুরোনো সব backup code সাথে সাথে বাতিল হয়; Authenticator বদলায় না। তারপর নতুন একটি code দিয়ে ধাপ ১–৩।
- [ ] অংশ ৫-এর test করুন, তারপর পুরোনো app-এর "Istiak Ads" entry মুছুন।

Source: `frontend/src/features/me/profile-screen.tsx:278-358`†; `frontend/src/features/auth/reauth-dialog.tsx:69-122`; `backend/accounts/views_2fa.py:248-299`†; `backend/core/access.py:40-53`।

### ২ — Admin checklist

- [ ] আগে থেকে save করা একটি অব্যবহৃত backup code নিন।
- [ ] **Settings → Employee 2FA → Your authenticator app → Change authenticator** → ধাপ ১–৩।
- [ ] অংশ ৫-এর test করুন, তারপর পুরোনো entry মুছুন।
- [ ] **হাতে কোনো backup code নেই:** UI থেকে বদলানোর পথ **[নেই]**। পুরোনো app রাখুন; সম্ভব হলে app-এর নিজের transfer/sync ব্যবহার করুন **[GOOGLE]**।

> **Admin-এর জন্য পরামর্শ:** Backup code কমে এলে, অন্তত ১টি থাকতে "Change authenticator" করুন (একই phone-এ নতুন QR scan করলেও হয়)। এতে নতুন ৮টি code পাবেন। পরে app-এর পুরোনো entry মুছুন।

Source: `backend/accounts/views_2fa.py:283-289`† (Regenerate শুধু Employee-এর)।

---

## ৩. Phone ও app দুটোই বদলাচ্ছে

### Login screen-এ backup code ব্যবহার [LIVE-UI]

**Username**, **Password** → **Sign in** → **Enter verification code** screen-এ **Use a backup code instead** → code লিখুন → **Verify**।

**Backup code দিয়ে login করা আর Authenticator বদলানো এক নয়।** Login-এ code খরচ হয়, পুরোনো Authenticator আগের মতোই থাকে। বদলাতে হলে login-এর পরে "Change authenticator"-এ **আরেকটি** অব্যবহৃত backup code দিতে হয়। সেখানে পুরোনো Authenticator-এর code লাগে না।

**Trust this device for 30 days** tick করলেও পরের login-এ code চাইবে। **[REPO]**

Source: `frontend/src/features/auth/verify-code-form.tsx:44-49,84-138`; `backend/accounts/views_2fa.py:227-245,318-333`†; `backend/accounts/twofactor.py:204-233`†।

### কোন অবস্থায় কী করবেন

| হাতে যা আছে | Employee | Admin |
| --- | --- | --- |
| পুরোনো Authenticator | ৩ক | ৩ক |
| পুরোনো app নেই, ২+ অব্যবহৃত backup code | ৩খ | ৩খ |
| পুরোনো app নেই, ঠিক ১টি code, কোথাও **আগে থেকে sign in** আছে | ওই session থেকে সরাসরি Change authenticator | একই |
| পুরোনো app নেই, ঠিক ১টি code, কোথাও sign in নেই | Admin-এর **Reset 2FA** (৩গ)। Code দিয়ে login করবেন না, কাজ হবে না। | **Authenticator বদলানোর পথ [নেই]** (৩গ) |
| কিছুই নেই | ৩গ | ৩গ |

### ৩ক. পুরোনো Authenticator হাতে আছে

**Employee**

- [ ] নতুন app Google-এর transfer নিতে পারলে ১খ করা যায় **[GOOGLE]**।
- [ ] না হলে: backup code থাকলে অংশ ২-এর ধাপ ১–৩; না থাকলে আগে **Regenerate codes** (password + পুরোনো app-এর code)।
- [ ] নতুন phone/app দিয়ে অংশ ৫-এর test।

**Admin**

- [ ] নতুন app transfer নিতে পারলে ১খ **[GOOGLE]**।
- [ ] না হলে একটি backup code দিয়ে **Change authenticator**।
- [ ] Code নেই এবং transfer হয় না: UI-তে পথ **[নেই]**। পুরোনো phone/app মুছবেন না।

### ৩খ. পুরোনো app নেই, অব্যবহৃত backup code আছে

**Employee ও Admin — একই ধাপ**

- [ ] কোথাও sign in না থাকলে প্রথম code দিয়ে login করুন (**Use a backup code instead**)।
- [ ] নিজের menu-তে গিয়ে **Change authenticator** → **দ্বিতীয়** code → **Continue**।
- [ ] নতুন phone-এ QR scan → **Confirm new authenticator**।
- [ ] নতুন ৮টি code save → tick → **Done**।
- [ ] অংশ ৫-এর test। Phone হারিয়ে থাকলে password-ও বদলানো ভালো (Employee: **My Profile**-এ; Admin-এর জন্য password বদলের screen **[নেই]**)।

### ৩গ. Authenticator ও backup code দুটোই নেই

**Employee**

- [ ] সামনাসামনি Admin-কে জানান।
- [ ] Admin অংশ ৪-এর **Reset 2FA** করবেন।
- [ ] আপনি username ও password দিয়ে **Sign in** করুন। ERP নিজে থেকেই **Turn on 2-step verification** দেখাবে।
- [ ] QR scan → **6-digit code** → **Verify & turn on**।
- [ ] **Save your backup codes** → save → tick → **Finish & go to dashboard**।

**Admin**

- [ ] **ERP-তে recovery flow [নেই]।** অন্য Admin-ও reset করতে পারেন না।
- [ ] কোথাও এখনও sign in থাকলে window বন্ধ বা Log out করবেন না; developer/owner-কে জানান। তবে অব্যবহৃত backup code ছাড়া ওই session থেকেও Authenticator বদলানো যায় না।
- [ ] অংশ ৪-এর "একমাত্র Admin" দেখুন।

---

## ৪. কেউ locked out

### আগে বুঝুন কোন ধরনের lock

| সমস্যা | সমাধান |
| --- | --- |
| "Too many wrong attempts. This account is locked for … minutes." — ৫ বার ভুল | অপেক্ষা করুন (১৫ মিনিট)। Unlock button **[নেই]**; Reset 2FA বা Reset password lock তোলে না। |
| অল্প সময়ে অনেক চেষ্টা (একই network থেকে মিনিটে ১০টি) | এক মিনিটের বেশি অপেক্ষা করুন। Office-এর সবার internet IP এক হলে সবার চেষ্টা একসাথে গোনা হতে পারে। |
| Phone/Authenticator ও backup code নেই | Employee: **Reset 2FA**। Admin: **[নেই]**। |
| শুধু password ভুলে গেছেন | Employee: **Reset password**। Admin: **[নেই]**। |

**[REPO]** Source: `backend/accounts/security.py:17-19,86-116`; `backend/accounts/views_2fa.py:63-92,417-447`†; `backend/accounts/views.py:52-89`।

### কে কাকে reset করতে পারে [REPO]

| কে করছেন → কার account | Reset 2FA | Reset password |
| --- | --- | --- |
| Admin → একই company-র Employee | হ্যাঁ | হ্যাঁ |
| Admin → অন্য Admin | **না** | **না** |
| Admin → নিজে | **না** | **না** |
| Employee → যে কেউ | **না** | **না** |

কারণ: reset শুধু Employee ID দিয়ে Employee record খোঁজে। Admin account-এর Employee record থাকে না, তাই list-এও আসে না। Employee form দিয়ে শুধু Employee role তৈরি হয়।

Source: `backend/accounts/views_2fa.py:409-423,450-459`†; `backend/people/services.py:171-189`; `backend/accounts/management/commands/create_admin.py:57-73`; test `backend/tests/test_twofactor.py:336-385`†।

> Login screen-এর "Lost phone and codes? Admin can reset 2FA from Settings" লেখাটি **শুধু Employee account-এর জন্য সত্য**।

### Admin যেভাবে Employee-র 2FA reset করবেন [LIVE-UI]

- [ ] Employee-কে **সামনাসামনি যাচাই** করুন।
- [ ] **Settings → Employee 2FA** → নাম search → সেই সারিতে **Reset 2FA**।
- [ ] **Reason for reset** লিখুন (বাধ্যতামূলক) → **Continue**।
- [ ] **Confirm it's you**: **আপনার নিজের** password ও **আপনার** authenticator code (বা আপনার একটি অব্যবহৃত backup code) → **Reset 2FA**।
- [ ] "2FA reset saved" দেখুন।
- [ ] Employee-কে অংশ ৩গ-এর ধাপে নতুন করে enroll করতে বলুন।

**Reset-এর ফল [REPO]:** Employee-র পুরোনো Authenticator ও সব backup code সাথে সাথে বাতিল; সব device থেকে sign out; password অপরিবর্তিত; পরের password login-এ **নতুন enrollment বাধ্যতামূলক**। কে, কখন, কেন করেছেন তা log হয়।

Source: `frontend/src/features/admin-c/settings/two-factor-page.tsx:120-218`†; `frontend/src/messages/en.json:1249-1261`†; `backend/accounts/views_2fa.py:450-487`†; `backend/accounts/twofactor.py:249-262`†; test `backend/tests/test_twofactor.py:348-376`†।

### Admin যেভাবে Employee-র password reset করবেন [LIVE-UI]

- [ ] **Settings → Employee 2FA** → সারিতে **Reset password**; অথবা **People → Employees** → ওই Employee-র edit → **Reset password**।
- [ ] **Reason for reset** → **Continue** → আপনার password ও code → **Reset password**।
- [ ] Login slip **সামনাসামনি** দিন, তারপর **I have handed it over**। এটি একবারই দেখায়।
- [ ] Employee temporary password দিয়ে sign in করে **Create a new password**-এ নিজের password দেবেন।

**ফল [REPO]:** সব device sign out; **পুরোনো Authenticator ও backup code থেকে যায়**। তাই phone হারানোর সমাধান এটি নয়। দুটোই হারালে **Reset password ও Reset 2FA দুটোই** করুন। প্রতিটির জন্য আলাদা "Confirm it's you" লাগে; দ্বিতীয়বার নতুন ৬ সংখ্যার code-এর জন্য অপেক্ষা করুন।

Source: `frontend/src/features/employees/reset-password.tsx:54-151`; `frontend/src/features/employees/employee-form.tsx:604-605`; `frontend/src/features/employees/employees-screen.tsx:136-137`; `backend/accounts/views_2fa.py:417-447`†; test `backend/tests/test_twofactor.py:291-312`†।

### "Forgot password?" সম্পর্কে

Login screen-এ **Forgot password?** → **Send request to admin** করলে request জমা হয় **[REPO]**, কিন্তু Admin-এর কোনো screen-এ সেই request দেখানোর ব্যবস্থা পাওয়া যায়নি **[নেই]**। **Admin-কে মুখে বা সামনাসামনি জানান।**

Source: `frontend/src/features/auth/forgot-password-form.tsx:47-83`; `backend/accounts/views_2fa.py:361-397`†।

### একমাত্র Admin locked out

- **Supported maintainer recovery procedure repository বা deployment document-এ [নেই]।** `docs/backend/backend-plan.md:1219-1220`† এটিকে এখনও অমীমাংসিত সিদ্ধান্ত হিসেবে রেখেছে।
- প্রথম installation-এর Admin তৈরির script আছে (`release/DEPLOY.md:111-113`, এখনকার working copy; `scripts/cpanel/step5_create_admin.py:1-5`)। এটি হারানো account-এর **recovery হিসেবে documented নয়**; এই গাইড সেটি বা কোনো database পরিবর্তন করতে বলে না।
- করণীয়: owner ও developer মিলে একটি লিখিত, পরিচয় যাচাইসহ recovery procedure ঠিক করুন — **দরকার পড়ার আগেই**।

### এখনই যা প্রস্তুত রাখবেন

- [ ] Admin: অন্তত ২টি অব্যবহৃত backup code নিরাপদ জায়গায়, phone থেকে আলাদা।
- [ ] Admin: Authenticator-এর sync বা দ্বিতীয় device-এ transfer বিবেচনা করুন **[GOOGLE]**।
- [ ] Employee: backup code save করে রাখুন; কমে এলে **Regenerate codes**।
- [ ] Backup code কাউকে দেবেন না, Admin-কেও না।

---

## ৫. বর্তমান session খোলা রেখে নতুন login test

ERP-তে নতুন জায়গায় sign in করলে আগের session sign out হয় না, তাই এই test করা যায়। **[REPO]** (`backend/accounts/views.py:91-95`)

- [ ] বর্তমান window **খোলা ও signed in** রাখুন; Log out চাপবেন না।
- [ ] Private window খুলুন (Chrome: `Ctrl+Shift+N`)। আগের সব private window বন্ধ থাকা ভালো।
- [ ] `https://team.istiakads.com/login/` → **Username**, **Password** → **Sign in**।
- [ ] **Enter verification code**-এ **নতুন** app-এর code → **Verify**। এইমাত্র কোনো code ব্যবহার করে থাকলে পরের code-এর জন্য অপেক্ষা করুন।
- [ ] Dashboard খুললে test সফল। **শুধু private window-তে** account menu → **Log out**, তারপর বন্ধ করুন।
- [ ] Backup code test করতে হলে মনে রাখুন সেটি **স্থায়ীভাবে খরচ হবে**; শুধু test-এর জন্য করার দরকার নেই।
- [ ] ২ বার ব্যর্থ হলে থামুন। ভুল চেষ্টা account lock-এ গোনা হয়; মূল window-তে বসে কারণ দেখুন (phone-এর সময় automatic আছে কি, সঠিক "Istiak Ads" entry কি)।

### কখন কোন session থাকে [REPO]

| কাজ | বর্তমান window | অন্য device/window |
| --- | --- | --- |
| নতুন login (private window) | থাকে | থাকে |
| Phone transfer/sync | থাকে | থাকে |
| **Regenerate codes** | থাকে | থাকে |
| **Confirm new authenticator** | থাকে | **sign out হয়** — তাই private test এর পরে করুন |
| Admin-এর **Reset 2FA** / **Reset password** | Admin-এর নিজের window থাকে | **ওই Employee-র সব session sign out হয়** |

Reset-এর পরে Employee-র পুরোনো session রাখা সম্ভব নয়। Admin নিজের window খোলা রাখবেন; Employee নিজের device-এ বা private window-তে নিজেই password দিয়ে enroll করবেন।

দুই ঘণ্টা কোনো ব্যবহার না হলে session শেষ হতে পারে (`backend/config/settings/base.py:82-83`)।

Source: `backend/accounts/views_2fa.py:157-167,403-406`†; `backend/accounts/twofactor.py:135-146`†।

---

## ৬. যেসব flow নেই (সারাংশ)

| Flow | অবস্থা |
| --- | --- |
| Admin-এর 2FA reset (অন্য Admin বা নিজে) | **[নেই]** |
| Admin-এর password reset বা password বদলের screen | **[নেই]** (`backend/accounts/views.py:128-134`) |
| একমাত্র Admin-এর recovery procedure | **[নেই]** |
| Admin-এর **Regenerate codes** | **[নেই]** |
| পুরোনো Authenticator code দিয়ে "Change authenticator" শুরু | UI-তে **[নেই]**। Server-এ এমন পথ আছে, কিন্তু কোনো screen তা ব্যবহার করে না **[REPO]** (`backend/accounts/views_2fa.py:334-335`†; `frontend/src/features/auth/change-authenticator.tsx:84-96`) |
| হারিয়ে যাওয়া নতুন backup code আবার দেখা | **[নেই]** |
| Lock হওয়া account হাতে unlock | **[নেই]** |
| Forgot-password request Admin-কে দেখানো | **[নেই]** |
| পুরোনো setup QR আবার দেখা | **[নেই]** |

## ৭. এই গাইডের অনুমান

- Server-এ 2-step verification চালু (`TWO_FACTOR_ENABLED=true`, `release/DEPLOY.md:98`, এখনকার working copy)। Live server-এর setting যাচাই করা হয়নি। এটি বন্ধ থাকলে 2FA-র page ও card দেখায় না।
- Backend deploy বদলালে, বা স্থগিত backup-code release চালু করলে, এই গাইড আবার যাচাই করতে হবে।
