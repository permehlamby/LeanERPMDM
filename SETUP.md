# Opsætning: mdm-ui mod kernen

Intet her ændrer kernens kode eller database. Appen bruger det Supabase-projekt, som finance-ui allerede bruger (fælles brugere og rettigheder).

## 1. Fælles login-projekt
Forudsætning: finance-ui's opsætning er gjort (migrationerne 0001..0008, hook slået til, JWT med asymmetriske nøgler, kernen stoler på udstederen). Se finance-ui's `SETUP.md`.

Kør `supabase/migrations/mdm_0001_shared_access.sql` på det samme projekt. Adgangskoden står kun i din egen terminal:
```
$env:DATABASE_URL = "postgresql://postgres.<ref>:<adgangskode>@aws-0-eu-west-1.pooler.supabase.com:5432/postgres"
npm run migrate            # viser målet og stopper
npm run migrate -- --yes
```
Migrationen:
- gør `app_user_access` til én række pr. bruger og app (eksisterende rækker bliver `finance-ui`),
- begrænser mdm-ui's rettigheder til `read.config`, `read.pii`, `write.config`, `write.master`,
- tilføjer `bind_session_to_app` og en opdateret token-hook, som vælger adgang efter sessionens app (uden binding: `finance-ui`, så finance-ui er upåvirket).

Test finance-ui bagefter: log ud og ind, og tjek at selskabsvælgeren stadig viser selskaber.

## 2. Giv en bruger adgang (administrator)
```sql
insert into public.app_user_access (user_id, tenant_id, app_code, permissions, note)
values ('<user uuid>', '<kernens tenant uuid>', 'mdm-ui', array['read.config'], 'Kun læsning');
-- navne og adresser på partnere:  array['read.config','read.pii']
-- vedligehold af enhedsomregninger (bygget): 'write.config'. Partnere ('write.master') og varer ('write.config') er ikke bygget endnu.
-- til en eksisterende række:  update public.app_user_access set permissions = permissions || array['write.config'] where user_id = '<bruger-id>' and app_code = 'mdm-ui';
-- brugeren logger ud og ind igen, så tokenet får rettigheden
```

## 3. Registrering i kernen: ikke nødvendig endnu
Stamdatalæsninger og -skrivninger kræver ikke en registreret app (kernen kaster kun `APP.NOT_REGISTERED` i `events:*`, `extensions:*` og `extension-definitions:*`; læst i kernens kode, ikke afprøvet her). finance-ui kører på samme måde uden registrering.
Registrér først appen, hvis den skal læse ændringsfeedet eller have egne udvidelsesfelter. Det kræver `apps.manage`, som ikke kan ligge i en Supabase-grant (tabellen afviser den), og kernen vælger enten en dev-nøgle (`Auth__DevSigningKey`) eller Supabase som udsteder, aldrig begge:
```
POST /v1/apps:register
{ "app_code": "mdm-ui", "name": "Stamdata", "company_scope": null }
```

## 4. Kør appen
```
copy .env.example .env     # udfyld VITE_APP_SUPABASE_URL og VITE_APP_SUPABASE_ANON_KEY (samme værdier som finance-ui)
npm install
npx vite                   # http://localhost:5174, CORE_PROXY_TARGET peger på kernen (standard http://localhost:5000)
```
Windows på denne maskine: brug `npm.cmd`/`npx.cmd`. Hvis vite fejler på `@rollup/rollup-win32-x64-msvc`: `npm.cmd install --no-save @rollup/rollup-win32-x64-msvc@<rollup-version>`.

## 5. Røgtest
1. Log ind. Appen viser "Henter adgang...", binder sessionen og forny tokenet. Fejl "ikke adgang": der mangler en række for `mdm-ui` i `app_user_access`.
2. Tjek tokenets claims: `app_code` = `mdm-ui`, `tenant_id`, `permissions`.
3. Partnere, Varer og Lagre indlæses. Svarer kernen `APP.NOT_REGISTERED` på en almindelig stamdatalæsning, er antagelsen i trin 3 forkert: skriv det ned som en anmodning til kernen.
4. Åbn finance-ui samtidig i en anden fane (port 5173): begge forbliver logget ind, og hver har sit eget `app_code`.
