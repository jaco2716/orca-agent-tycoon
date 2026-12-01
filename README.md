# Orca Agent Tycoon

Et plugin til Orca, der viser dine Claude Code-sessioner som små pixel-figurer på et diskotek.
Hvert workspace er et bord, agenter i gang danser, og din kø står ved DJ-pulten. Jo flere agenter der arbejder på én
gang, jo vildere bliver festen.

<img src="docs/screenshots/diskoteket.png" width="480" alt="Diskoteket med borde, DJ-pult, dansegulv, lounge, pipelines og bots">

## Features

- **Et bord pr. workspace** med isspand, flasker og et sæde pr. agent. Bordets skilt viser repo, branch, PR-nummer,
  CI, stemmer, åbne kommentartråde og git (`±` ikke committet, `↑` ikke pushet, `↓` bag standardbranchen).
- **Agenter i gang danser** på dansegulvet med et trin efter værktøjet: armene i vejret (Bash), robotten (Read/Grep),
  split (tests), stripperstangen (git push), ormen (SQL), moonwalk (web), headspin (simulator) og flere.
- **Festen vokser** med antallet af agenter og subagenter i gang, og ved tre kommer gæsten Remee ind på dansegulvet.
  Subagenter (også fra et workflow) danser med på gulvet.
- **DJ-pulten er din kø**: agenter, der venter på din tilladelse eller spørger dig om noget, færdige agenter, hvis svar
  du ikke har set (*din tur*), beslutninger fra en ordstyrer og PR'er, der venter på dig. *Næste* (tasten `n` eller
  statuslinjen) hopper til den, der har ventet længst.
- **Klik på en figur** for dens kort: tilstand, værktøj, kontekst, subagenter og de sidste tre prompts med svar. Herfra
  kan du hoppe til terminalen, kopiere en resume-kommando, sende den hjem eller give den en opgave.
- **Ny Claude i et rum** med ét klik: *Lav PR*, *Post PR*, *Test i sim*, *Kør tests*, *Ret review-kommentarer* eller
  din egen besked.
- **+ Rum** opretter et nyt worktree med en Claude i. Indsæt et PBI- eller PR-link, så vælges feature eller review af
  sig selv. **PBI'er** viser sprintets work items med *Start i nyt rum*.
- **Ryd op**: et rum, hvis PR er merget eller PBI er Done, får flyttekasser og kan fjernes med worktree og branch. Det
  sker kun, hvis intet er ucommittet eller upushet.
- **Driftsrummet** er et fast rum til ærinder uden PBI, med dine egne knapper.
- **Pipelines** kører som kasser på samlebånd og melder, når en kørsel fejler. **Orca-bots** sidder ved hver sin
  station under *Automatik*, og automations er robotter med nedtælling.
- **Dagen**: tidslinje pr. agent med genafspilning, statistik, præstationer og en standup-tekst til udklipsholderen.
- **Indsats pr. PBI**: agenttid, tid hvor agenterne ventede på dig, antal prompts og nye tokens.
- **Privat-tilstand** skjuler titler, prompts og svar, før du deler skærm.

### Festen

| 1 i gang | 3 i gang | 8 i gang |
|---|---|---|
| ![](docs/screenshots/fest-1.png) | ![](docs/screenshots/fest-3.png) | ![](docs/screenshots/fest-8.png) |

Agenter og subagenter tæller ens. LED-gulv og spotlys fra 1, diskokugle fra 2, lasere og Remee fra 3, højttalere fra 4
og konfetti fra 5. Er ingen i gang, er klubben mørk.

### DJ-pulten og rummene

<img src="docs/screenshots/dj-pult.png" width="400" alt="DJ-pultens kø"> <img src="docs/screenshots/rumkort.png" width="400" alt="Et rums kort">

### Dagen

<img src="docs/screenshots/dagen.png" width="400" alt="Dagens tidslinje">

## Sådan virker det

Plugin'et har to dele. En **worker** i baggrunden læser data og holder statuslinjen opdateret, også når panelet er
lukket. Et **panel** tegner diskoteket og har selv ingen netværksadgang. Workeren læser:

- **Orca**: `orca worktree ps`, `terminal list` og `automations list` giver workspaces, agenternes tilstand og værktøj.
  Hændelser fra Orca udløser en opdatering, højst hvert 2. sekund.
- **Claude Code**: `~/.claude/sessions` giver de kørende sessioner. Fra transcripts i `~/.claude/projects` læses
  kontekst, titel, prompts og dagens værktøjskald og tokens; kun dagens del og derefter kun det nye.
- **Azure DevOps** med din `AZURE_DEVOPS_EXT_PAT`, hvert minut: dine PR'er og dem, du er reviewer på, rummenes PR'er
  med tråde og CI, PBI-tilstande og pipelines. PBI-listen hentes, når du åbner den.
- **git** i hvert rum hvert 30. sekund: ucommittede filer, upushede commits og hvor langt bag rummet er. Git henter
  aldrig noget fra serveren.

Dagens log, tællere og præstationer gemmes i plugin'ets eget lager i 14 dage.

## Opsætning

Kræver macOS, Orca 1.4.248 eller nyere og Claude Code.

1. Hent repoet, og indlæs plugin-mappen i Orca:

   ```sh
   git clone https://github.com/jaco2716/orca-agent-tycoon.git
   cd orca-agent-tycoon
   orca plugin dev load ./plugin
   ```

   Orca viser, hvilken adgang plugin'et beder om. Kør kommandoen igen med `--approve <fingerprint>` fra svaret.
2. Åbn panelet **Orca Agent Tycoon** i Orcas højre sidebar. Første gang åbner kortet *Opsætning*:

   <img src="docs/screenshots/opsaetning.png" width="400" alt="Opsætningskortet">

   Alt kan stå tomt. Uden organisation er PR'er, pipelines og PBI'er slået fra, og uden mappe er der intet driftsrum.
   Kortet kan åbnes igen under *⋯ → Opsætning*.
3. Svarene gemmes i `orca-agent-tycoon.config.json` i repoets rod. Filen er i `.gitignore`, og
   `orca-agent-tycoon.config.example.json` viser formatet. Kun i filen kan du rette:
   - `prompts`: den første besked, knapperne sender (`feature`, `review`, `createPr`, `postPr`, `testInSim`,
     `runTests` og `fixReview`). `{ref}` er PBI- eller PR-linket, `{pr}` PR-nummeret. Brug fx dine egne skills:
     `"feature": "/start-pbi {ref}"`.
   - `workItemDigits`: det mindste antal cifre i et work item-nummer i et branchnavn. Har dine PR'er færre cifre end
     dine PBI'er, så sæt den, så en review-branch ikke læses som en PBI.
4. Azure DevOps læses med `AZURE_DEVOPS_EXT_PAT` fra miljøet eller `~/.zshrc`. Den gemmes ikke i config-filen.

Under Settings → Plugins → Orca Agent Tycoon kan du slå privat-tilstand og lyd til og vælge, hvornår færdige agenter
falder i søvn og bliver spøgelser.

## Udvikling

```sh
npm install          # TypeScript og Node-typer (ligger uden for plugin-mappen, der ikke må have symlinks)
npm run types        # henter Orcas typer til ./types
npm run check        # typetjek og tests
npm run preview      # forhåndsvisning med opdigtede data på http://127.0.0.1:8765/dev/preview.html
npm run reload       # genindlæser plugin'et i Orca efter en ændring af manifestet
```

Kodeændringer kører uden ny godkendelse; Orca genindlæser mappen selv. Forhåndsvisningen kan styres med
`?working=N` (festens størrelse), `?drawer=day|backlog`, `?setup=1`, `?privacy=1`, `?hour=23` og `?click=x,y`.

`plugin/src/worker.ts` og `worker/` læser data, `lib/` er ren logik med tests i `test/`, `panel/` tegner, og
`protocol.ts` er kontrakten mellem worker og panel.

## Begrænsninger

- Kun Azure DevOps til PR'er, pipelines og PBI'er, ikke GitHub eller GitLab.
- Plugins kan ikke skrive i en Orca-chat, kun i terminaler. For en chat starter knapperne en ny Claude i stedet.
- *Din tur* kender kun Orcas aktive workspace, ikke hvilken fane du kigger på.
- Kontekstvinduet skønnes (200k eller 1M); Claude Code skriver det ikke.
- Sessioner uden for Orca kan ses, men ikke åbnes eller sendes hjem.
