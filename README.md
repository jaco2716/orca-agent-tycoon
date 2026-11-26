# Orca Agent Tycoon

Et Orca-plugin, der viser dine Claude-sessioner som små pixel-figurer på et diskotek. Hvert Orca-workspace er et
bord med isspand og flasker og et sæde pr. agent. Når en agent går i gang, går den på dansegulvet og danser et trin,
der passer til værktøjet. Den stiller sig i kø ved din DJ-pult, når den venter på dig, og får en drink i baren, når
den er færdig. Jo flere agenter der er i gang på én gang, jo mere fest bliver der.

## Opsætning

Første gang Orca Agent Tycoon starter, åbner den kortet *Opsætning*. Det spørger om din Azure DevOps-organisation, projekterne
med dine PR'er, projekt og team til PBI-listen, dine pipelines, driftsrummets mappe og knapper, startpunktet for nye
rum og hvilke repos der har *Test i sim*. Svarene gemmes i `orca-agent-tycoon.config.json` i repoets rod, ved siden af
plugin-mappen. Filen er i `.gitignore`, så dine id'er og prompts ikke kommer i git. Alt kan stå tomt: uden organisation
er PR'er, pipelines og PBI'er slået fra, og uden mappe er der intet driftsrum. Kortet kan åbnes igen under *⋯ →
Opsætning*. `orca-agent-tycoon.config.example.json` viser formatet.

Kun i filen kan du rette den første besked, knapperne sender (`prompts`: `feature`, `review`, `createPr`, `postPr`,
`testInSim`, `runTests` og `fixReview`; `{ref}` er PBI- eller PR-linket, `{pr}` PR-nummeret). Her kan du også rette
`workItemDigits`, det mindste antal cifre i et work item-nummer i et branchnavn. Har dine PR'er færre cifre end dine
PBI'er, så sæt den, så en review-branch ikke læses som en PBI. Standardbeskederne er almindelig tekst. Bruger du dine
egne skills, kan du skrive dem dér, fx `"feature": "/start-pbi {ref}"`.

Azure DevOps læses med din `AZURE_DEVOPS_EXT_PAT` fra miljøet eller `~/.zshrc`. Den gemmes ikke i config-filen.

## Brug

- **Panelet "Orca Agent Tycoon"** ligger i Orcas højre sidebar (agent-ikonet). Det kan også åbnes som en stor fane med
  knappen **Fane** eller kommandoen *Orca Agent Tycoon: Åbn som fane*. Første gang tilføjer det repoet som mappe-workspace.
- **Statuslinjen** viser fx "3 arbejder · 2 din tur · 1 venter · 2 PR". Den er rød, når nogen venter på din
  tilladelse, og gul, når nogen venter på dit svar, når det er din tur, når en ordstyrer venter på en beslutning, eller
  når PR'er venter på dig. Klik på den for at tage den næste i din kø. Det samme gør kommandoen *Orca Agent Tycoon: Hop til den,
  der har ventet længst på dig* og tasten `n` i panelet. Hvert tryk går ét skridt videre i køen, og når køen ændrer
  sig, starter den forfra.
- **Din tur**: En agent, der er færdig, og hvis workspace du ikke har haft åbent siden, går hen til din DJ-pult med et
  grønt ✓ og venter dér, til du har set svaret. Først derefter går den i baren. Det tæller som set, når
  agentens workspace er det aktive i Orca, eller når du hopper til den fra panelet.
- **DJ-pulten** er din kø: agenter, der venter på din tilladelse, agenter, der spørger dig om noget, og agenter, hvor
  det er din tur (ældste først i hver), derefter beslutninger, en ordstyrer venter på, rød CI på dine PR'er, PR'er, du
  er reviewer på og ikke har stemt på (ikke kladder), og dine PR'er med kommentarer, du ikke har svaret på.
  Bunken af ønskesedler på pulten viser, hvor mange PR'er og beslutninger der venter, og skiltet over den, hvor mange
  agenter der venter (rødt ved tilladelse eller spørgsmål, gult ved din tur). Klik på pulten for at se køen med knapper.
- **Festen** følger antallet af agenter i gang på én gang: fra 1 lyser LED-gulvet og spotlysene, fra 2 hænger
  diskokuglen over gulvet, fra 3 kører laserne fra DJ-pulten, fra 4 kommer højttalerne frem ved dansegulvet, og fra 5
  regner det med konfetti, og **Remee** kommer ind og fester med: mørk hud, grå cowboyhat, sort skjorte og hvide bukser.
  Han går igen, når festen stilner af. Er ingen i gang, er klubben mørk.
- **Klik** på en figur for at se dens kort: tilstand, værktøj, kontekst, subagenter, kald i dag og *Hvor kom vi til?*
  (de sidste tre prompts med Claudes sidste svar efter hver). Kortet har knapperne *Gå til terminal*, *Åbn workspace*,
  *Kopiér resume* og *Send hjem* (lukker terminalen efter en bekræftelse; en Orca-chat kan ikke lukkes udefra, så den
  forsvinder bare fra diskoteket og kommer igen, når den arbejder igen). Klik på en robot for at se dens næste kørsel.
- **Det grønne +** ved rummets navn starter en ny Claude i rummet: med en fast opgave (knapperne) eller med din egen
  første besked og *Start Claude*. Rummets kort har samme afsnit. Et rum har ét sæde ved bordet pr. agent, skiftevis
  bag og foran bordet.
- **Driftsrummet** står altid øverst på diskoteket, når du har angivet en mappe i opsætningen. Mappen oprettes
  og tilføjes i Orca som mappe-workspace. Det er til ærinder, der ikke hører til en PBI, så PBI-rummenes tid,
  git-status og flyttekasser passer. Knapperne er dine egne fra opsætningen: en knap starter en Claude med sin besked
  med det samme, og har beskeden et `|`, skrives den i feltet, så du kan gøre den færdig (fx hvilket system eller
  hvilken branch), og så trykker du *Start Claude*.
- **Bots** (Orca-bots i `~/.orca/bots/`) er ikke rum. De sidder ved hver sin station nederst under *Automatik*, med
  navnet og hvornår bottens automations kører næste gang. En automation, der kører som en bot, vises ved botten og ikke
  som en robot. Botten bliver ved stationen: den taster, når den kører, og viser `!` eller `?`, når den venter på dig.
  Dens kørsler tæller ikke som *din tur*, men venter den på din tilladelse eller dit svar, kommer den i køen. Klik på
  stationen for bottens agenter og automations.
- **Ordstyreren**: Når en Claude koordinerer en Orca orchestration (fx med en ordstyrer-skill), står den ved
  DJ-pulten med sin liste, når den ikke arbejder. Dens kort viser opgaven, antal arbejdere og beslutninger, og arbejdernes kort
  viser, at de arbejder for den. Beslutninger, den venter på, kommer i din kø med knappen *Gå til ordstyreren*.
- **Rummets skilt** viser repo, rum og en statuslinje: PR-nummer, en CI-prik (grøn, rød, gul når den kører, grå i kø),
  stemmer (`✓2` godkendt, `…` venter på forfatteren, `✗` afvist), et brev med antal åbne tråde (gult, når nogen venter
  på dit svar), og git: `±3` filer ikke committet, `↑1` commits ikke pushet, `↓4` commits bag `origin`s standardbranch. Klik på
  skiltet for rummets kort med PR, git, PBI-tilstand og *Indsats*: agentarbejde, tid hvor agenterne ventede på dig,
  antal prompts og nye tokens på PBI'en.
- **Opgaveknapperne** *Lav PR*, *Post PR i Teams*, *Test i sim* (de repos, du har valgt), *Kør tests* og *Ret review-kommentarer*.
  Kun de knapper, der passer til rummet, vises (fx *Lav PR* kun uden PR). På en agents kort hedder de *Giv agenten en
  opgave*, når agenten kører i en terminal og er færdig med sin tur: så skrives opgaven i dens terminal, og den beholder
  sin kontekst. Orca Agent Tycoon tjekker Orcas tilstand lige før og skriver aldrig til en agent, der arbejder, venter på din
  tilladelse eller spørger dig om noget. Ellers, og ved rummets **+**, hedder de *Ny Claude i rummet* og starter en ny
  Claude med opgaven som første besked (chat eller terminal efter din indstilling i Orca). *Ret review-kommentarer*
  committer lokalt og hverken pusher eller svarer i PR'en, før du har set rettelserne.
- **Ryd op**: Et rum, hvis PR er merget, eller hvis PBI er Done, får flyttekasser og bliver på diskoteket, også når
  agenterne er gået. *Ryd op* på rummets kort fjerner worktreet og branchen efter en bekræftelse. Orca Agent Tycoon nægter, hvis
  det er repoets egen mappe, hvis en agent stadig arbejder eller venter, eller hvis git (tjekket lige før) har filer,
  der ikke er committet, eller commits, som ingen remote har. Orca sletter kun branchen, når den kan se, at den er merget.
- **Pipelines**: Et samlebånd pr. pipeline (App-builds, CSA, REST.Core og REST.Business) med de fire nyeste kørsler.
  Kørsler i gang kører på båndet, færdige står for enden (grøn lykkedes, rød blinker ved fejl), og kørsler i kø venter
  forrest. Fejler en kørsel, kommer der en besked (og en lyd, hvis lyden er slået til). Klik på et bånd for kørslerne
  med links.
- **+ Rum** (knap i værktøjslinjen) opretter et nyt worktree i Orca og starter en Claude i det. Vælg
  *Ny feature* (PBI-link eller nummer, Claude starter med din `feature`-besked), *Review af PR* eller *Andet*. Indsætter
  du et link, vælger Orca Agent Tycoon selv typen: et PR-link giver review, et PBI-link feature. Et review henter PR'ens branch,
  gennemgår diffen i to runder med subagents, retter ingen kode og samler fundene som udkast til PR-kommentarer uden at
  poste dem. Repo, navn, startpunkt og første besked kan rettes. Knappen kan ikke trykkes igen, mens rummet oprettes. Orcas setup-hook gør mappen klar (fx `node_modules` og `yarn install`), og
  worktreet bliver et nyt rum på diskoteket.
- **PBI'er** (knap i værktøjslinjen): sprintets PBI'er og Bugs fra Azure DevOps. Vælg sprint (de næste to, det aktive
  og de sidste fem), person (*Mine*, *Alle* eller én person) og tilstande (Done og Paused er skjult, til du slår dem
  til). *Start i nyt rum* åbner *Nyt rum* udfyldt med PBI'ens link, et navn ud fra titlen og din `feature`-besked.
  Har PBI'en allerede et rum, står der *Gå til rummet* i stedet. *ADO* åbner PBI'en i browseren.
- **Værktøjslinjen** er én række: tællerne (kun dem over 0, i ord), *Næste*, *+ Rum*, *PBI'er*, *Dagen* og *⋯*. *Dagen*
  har fanerne *Tidslinje* (dagens bjælker pr. agent og genafspilning af dagen) og *Statistik* (værktøjskald,
  testkørsler, push, nye tokens, præstationer og dagens medarbejder) og knappen *Kopiér standup* (en tekst til Teams).
  *⋯* har *Privat*, *Lyd* og *Fane*. Står der "Privat" blandt tællerne, er privat-tilstand slået til. Tasterne `n` og
  `Esc` virker i panelet.
- **Størrelse**: Orca Agent Tycoon bruger store pixels på et panel, der er 540 px eller bredere, men kun når hele diskoteket kan
  være i panelets højde. Ellers bruger det små pixels og flere rum pr. række, så du ikke skal scrolle.
- **Privat-tilstand** skjuler titler, prompts, værktøjs-input, svar og subagenternes opgaver. Slå den til, før du
  deler skærm, for værktøjs-input kan indeholde prod-data.

### Hvad figurerne gør

| Tilstand | Figuren |
|---|---|
| Arbejder | går på dansegulvet og danser et trin efter værktøjet: armene i vejret (Bash), robotten (Read/Grep), split (tests), stripperstangen (git push), ormen (sqlcmd), moonwalk (web), peger mod diskokuglen (PostHog), headspin (simulator), klapper (todo), snurrer rundt (artefakter) og almindelig dans (Edit og resten) |
| Venter på din tilladelse | stiller sig i kø ved *DJ-pulten* med rødt `!` |
| Venter på dit svar | læner sig tilbage med gult `?` |
| Færdig | jubler med ✓ og konfetti og venter ved DJ-pulten med ✓, til du har set svaret. Så får den en drink i baren, og efter en halv time sover den på sofaen i loungen |
| Ordstyrer for en orchestration | står ved DJ-pulten med sin liste, når den ikke arbejder |
| Inaktiv i et døgn | bliver et spøgelse i loungen |
| Fejlet / afbrudt | røgsky / `!?` |
| Nogen har skrevet på rummets PR | holder et brev, når den ikke arbejder |

Subagenter er små hjælpere med en kasket i agenttypens farve. Kontekst-bjælken over hovedet bliver rød over 80 %, og
ved komprimering kører papirerne gennem makulatoren. Hatten viser level (efter antal værktøjskald), og pokalen
viser dagens medarbejder. Sessioner uden for Orca (VS Code, terminal) sidder ved cafébordene, og dine Orca-automations
er robotter med nedtælling under *Automatik*, efter bottenes stationer. Du står bag DJ-pulten med høretelefoner og
nikker med, når der danses.

### Indstillinger

Settings → Plugins → Orca Agent Tycoon: privat-tilstand, lyd (kræver, at panelet er åbent og har fået et klik), minutter før
en færdig agent falder i søvn og timer før en session bliver et spøgelse.

## Hvor data kommer fra

Panelet har ingen netværksadgang. Workeren læser lokalt og taler kun med Orca og Azure DevOps:

- `orca worktree ps`, `orca terminal list` og `orca automations list`: workspaces, agenternes tilstand, værktøj,
  prompts og automations (med den bot, de kører som). En bots id står i `bot.json` i dens mappe.
- Orca-eventet `agent.status.changed` og hooken `agent.tool.after`, som kun observerer: de udløser en opdatering
  (højst hvert 2. sekund).
- `~/.claude/sessions/<pid>.json`: alle kørende Claude-processer. `ORCA_AGENT_PANE`, `ORCA_TERMINAL_HANDLE` og
  `ORCA_WORKSPACE_ID` i processens miljø kobler en session til sin Orca-terminal.
- Sessionens transcript i `~/.claude/projects/…`: kontekst, komprimering, titel og dagens værktøjskald, prompts og
  tokens. Tokens tælles én gang pr. request og uden cache-læsninger (input, cache-skrivninger og output), for
  cache-læsningerne er omkring 70 gange så mange og koster næsten intet. Kun dagens del læses, og derefter kun det, der er kommet til.
- `…/<session>/subagents/*.meta.json`: subagenter.
- Azure DevOps' REST-API med din `AZURE_DEVOPS_EXT_PAT`. Orca starter workeren uden dine shell-variabler, så den
  læser PAT'en fra `~/.zshrc`. PAT'en bliver i workeren og logges aldrig.
  - PBI-listen: sprints, PBI'er, tilstande og hvem du er. Svarene gemmes i et minut, sprintlisten i ti.
  - Hvert minut: dine aktive PR'er og dem, du er reviewer på (i projekterne fra opsætningen), hvert worktrees PR fundet
    ud fra branchen og `origin`-remoten, tråde og build-policies for de åbne PR'er, rummenes PBI-tilstande og dine
    pipelines: de seneste kørsler af YAML-builds og deployments af klassiske releases. Fejler et kald, beholder Orca Agent Tycoon
    det, det vidste, og viser "ADO ⚠" i værktøjslinjen.
- `git status`, `git rev-list` og `git symbolic-ref` i hvert rum hvert 30. sekund. Git henter aldrig noget, så "bag
  master" er i forhold til sidste `git fetch`.
- `orca agent launch` til *Start Claude* og knapperne under *Ny Claude i rummet*, og `orca worktree rm --delete-branch`
  til *Ryd op*. `orca repo add --kind folder` opretter driftsrummet én gang.
- `orca orchestration run-list`, og for hver kørsel, hvis ordstyrer er på diskoteket, `gate-list` og `worker-list`, hvert
  30. sekund sammen med git. `open` åbner en PR fra *Næste*, når køen bruges fra statuslinjen eller kommandopaletten.

Workeren gemmer dagens log, tællere, levels og præstationer i plugin'ets eget lager (14 dage), og tid og tokens pr.
PBI uden udløb. *Standup* og *Kopiér resume* bruger `pbcopy`.

## Udvikling

```sh
npm install          # TypeScript og Node-typer til typetjek (ligger uden for plugin-mappen)
npm run types        # henter Orcas typer til ./types
npm run check        # typetjek og enhedstests (test/*.test.ts, kører med Node direkte)
npm run preview      # bygger panelet og serverer det på http://127.0.0.1:8765/dev/preview.html
npm run reload       # genindlæser plugin'et i Orca efter en ændring (se dev/reload.sh)
```

Forhåndsvisningen bruger opdigtede data (`dev/scenario.js`) og kan styres med `?hour=23`, `?privacy=1`,
`?drawer=day|backlog` (med `&tab=stats` for statistikken), `?menu=1`, `?working=N` (festens størrelse) og `?click=x,y`
(fx DJ-pulten, et skilt eller
et samlebånd).

Opbygning: `plugin/` er selve plugin'et. `src/worker.ts` og `src/worker/sources.ts` læser data,
`src/lib/` indeholder ren logik (verden, transcripts, historik, værktøjer), og `src/panel/` tegner diskoteket
(layout, figurer, tegning og HTML-brugerflade). `src/protocol.ts` er kontrakten mellem worker og panel.

Ting at vide om Orca 1.4.256:

- Plugin-mappen må ikke indeholde symlinks, så `node_modules` ligger i repo-roden.
- Kodeændringer kører uden ny godkendelse. Orca genindlæser mappen selv, når en fil ændres. Det gælder kun, så længe
  manifestet ikke har `keybindings` eller `vmRecipes`. De binder godkendelsen til filernes præcise indhold, så hver
  ændring kræver en ny godkendelse. Workeren nægter desuden at starte, når `.orca/` ligger i mappen, fordi Orca
  hasher mappen forskelligt ved godkendelse og ved start. Derfor har Orca Agent Tycoon ingen egen genvej.
- Ændres `orca-plugin.json`, skal adgangen godkendes igen. `npm run reload` gør det, men kun når adgangen er præcis
  den samme som før.

## Begrænsninger

- Kontekstvinduet skønnes: 200k, eller 1M når en session har brugt mere end 200k. Claude Code skriver ikke vinduet.
- Kun Azure DevOps understøttes til PR'er, pipelines og PBI'er, ikke GitHub eller GitLab.
- En PR uden build-policy får ingen CI-prik.
- Plugins kan ikke skrive i en Orca-chat, kun i terminaler (adgangen `terminal:send`). For en chat starter
  opgaveknapperne derfor en ny Claude i rummet i stedet for at give agenten opgaven.
- *Indsats* tælles fra første gang, Orca Agent Tycoon ser en session i rummet, og kun mens Orca kører. Tid, hvor flere agenter i rummet venter på dig
  samtidig, tæller én gang pr. agent. Subagenters tokens er ikke med.
- *Din tur* kender kun Orcas aktive workspace, ikke hvilken fane du kigger på. Har et rum flere agenter, tæller de
  alle som set, når rummet er åbent. Første gang efter opdateringen tæller alle færdige agenter som set.
- Ordstyrer-visningen læser felterne fra `orca orchestration … --full` lempeligt, fordi formatet ikke er beskrevet, og
  den er kun afprøvet med opdigtede data.
- En fejlet pipeline meldes kun, mens Orca kører, og kun hvis kørslen sluttede for under 15 minutter siden.
- Sessioner uden for Orca kan ses, men ikke fokuseres eller sendes hjem.
- Orca-chats har ingen terminal, og plugins kan ikke lukke dem. *Gå til* åbner deres workspace, og *Send hjem* skjuler
  dem kun, til de arbejder igen.
