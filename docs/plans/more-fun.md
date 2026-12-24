# Plan: a more fun default game

Status: **built** (all six, PRs #59 to #64); accepted (2026-12-23: Steve asked for a plan for each of six recommendations, then for each to be built in order). Each section is one PR. Each ends with a **review**: the plan checked against the recommendation it came from, and what that check changed.

The recommendations came from reading the default pack and from scripted test fights in both levels. The roadmap's features are built, but the default game doesn't show them off yet.

Rules for all six:

- Tuning is content, not code, so creators can change or turn off everything here. New schema fields come with a version bump, a migration and its test, and the generated Forge form.
- Packs made before this keep loading and playing.
- Rules live as pure functions in `src/sim` with unit tests.

---

## F1. Punchier knockouts (schema v14)

**Recommendation.** Enemies vanish the moment their health runs out. They should fly back, crash down and fade. The full four-hit combo does 48 damage and the basic enemy has 50 health, so it gets back up with 2 health left; make the combo a knockout. The player glows red both when attacking and when hurt; give attacks a different look.

**Plan.**

- `src/sim/knockout.ts`: a `Fallen` body with a position, velocity, facing and age. `launchFallen`, and `stepFallen` (gravity, one bounce, slide to a stop, stay inside the stage, fade), are pure.
- The store still removes a beaten enemy at once, so waves, tokens and scores don't change. `hurtEnemy` hands the enemy's look and its launch to the scene's `FeelState`, and a new `Fallen` component draws the bodies with the model's `dead` clip. They have no collider and can't be hit.
- `settings.feel.ko`: `enabled`, `launch` (minimum speed back and up; a harder hit launches further), `hitStop`, `shake`, `rest` (time on the ground) and `fade`.
- `uppercut` goes from 20 to 24 damage, so the full combo does 52.
- Hurt stays the only red flash. A player's attack keeps their colour with a pale glow, and an enemy's wind-up flashes white with no red.

**Review.**

- Fly back, crash down, fade: covered. The crash needs a landing cue, so a body kicks up dust when it lands.
- Enemies also fall to thrown bodies, projectiles and the end of a boss fight. All of these must leave a body, so the launch belongs in `hurtEnemy`, not in combat.
- Crowds: the 32-enemy stress level could leave 32 extra skinned models. Fallen bodies are capped at 12, oldest out first.
- The boss knockout has its own slow motion. The body must fall during it, so fallen bodies step with the simulation, not with the frame clock.

## F2. A reason to fight well (schema v15)

**Recommendation.** Score has little purpose, and a coin is worth 500 while a knockout is worth 100. Add a combo counter, bonuses for variety and avoiding damage, a grade per level, and saved bests.

**Plan.**

- `src/sim/style.ts`: a `Combo` per player (hits, the different moves used, time left). A landed hit adds to it. It ends when `scoring.combo.window` runs out or the player is hurt, and pays `perHit` × hits plus `perMove` × extra different moves, from `minHits` up.
- The end of a level is graded S to D from 100 points: defence (damage taken against max health), style (best combo and different moves used) and speed (against a par time).
- `scoring` gains `combo`, `grade` (the point split, targets and grade thresholds) and `noDamage` (a bonus). A level can set `par` seconds; without it, par is estimated from its length and its enemies.
- Bests (score, grade and time) are kept in this browser per level, for the exact set of packs in use, and separately for one and two players. The level select shows them, and the results say NEW BEST.
- HUD: a big hit counter on each player's side, and the bonus as it's paid. Coins drop to 100.

**Review.**

- Combo counter, variety, avoiding damage, grade and saved bests: all covered.
- `score` runs across a whole run, so a level's best needs that level's own share. The store records the score each level starts with.
- Repeating the same jab could farm the counter. Variety pays more than length, and the grade's style points need different moves.
- Losing a life or using a continue must not reset the damage count, or dying would improve the grade. Damage is counted for the whole level attempt.
- Forge sandboxes and retuned packs must not write bests for the real game. Sandboxes never save, and the pack set is part of the key.

## F3. Fighters and moves that look different (schema v16)

**Recommendation.** Every fighter, including the boss, is the same robot in another colour and size. Nearly every attack uses the same punch animation, even the jump kick.

**Plan.**

- Add the KayKit Adventurers characters (CC0, by Kay Lousberg), which have punches, a kick, a throw, a block, dodges, hit reactions and two falls. Strip the clips and held items we don't use, so each file is a fraction of its 3.6 MB.
- Cast: the player is the Rogue; the runner (FAST) a skeleton; the ambusher (FLANKER) the hooded Rogue; the THROWER the Mage, firing a bolt; the HEAVY the armoured Knight; BIG HARV the Barbarian. BASIC and BRUISER stay robots, the common troops, told apart by the BRUISER's pipe.
- A model gains optional `moveClips`: the clip (and speed) for each move id. It wins over the move's own `clip`. Every move the default fighters use gets a fitting clip, with speeds set so the blow lands in the active frames.
- States that had no clip (block, dodge, hit, get up, held) get one.

**Review.**

- Different bodies and different moves: covered. No two roles share a body except BASIC and BRUISER, on purpose.
- Changing the moves' own `clip` names would break packs that use the robot with default moves. `moveClips` on the model avoids that: moves keep their robot clips.
- Colour is how players tell enemies apart today. New bodies carry their own textures, tinted lightly where a type needs to stand out.
- Gameplay must not change with the art: colliders, hitboxes and timing stay as they are.
- Files loaded before a run grow. The loading screen already preloads them; the budget is 5 MB in total.

## F4. More memorable levels (schema v17)

**Recommendation.** Both levels are mostly "walk, lock, clear the wave". Give each a set piece, such as a moving truck or dock hazards, add a mid-boss to level 1, then build a third level. Fix enemies getting stuck behind platforms.

**Plan.**

- **Enemies walk around props.** `src/sim/avoid.ts` steers round solid props on the way to the attack spot, and an enemy doesn't attack through one.
- **Hazards** (`hazards`, a content record): `sweep` crosses the screen along the lane (a truck, a trolley) and `drop` falls on a marked spot (a crane's crate). Each has a warning time, size, damage and reaction, and hits enemies as well as players.
- A level's `hazard` trigger starts one: how many, how often, at which depths, and whether it runs until the current fight is won.
- **Back Alley**: a delivery truck charges through the second fight, and a mid-boss (CLANK, a big scrap robot) holds the end of that street without ending the level.
- **The Docks**: a crane drops crates during the double-HEAVY fight.
- **A third level, The Foundry**: its own theme and music, falling slag and runaway trolleys, tighter mixed waves, and a final boss, THE CONDUCTOR, who fights at range.
- The Forge's level editor places hazards like fights, and hazards get the generated form.

**Review.**

- Set piece in each level, mid-boss, third level and the platform fix: all covered.
- A hazard has to be fair. It always warns first, with a marking on the ground where it will hit and a sound. The attacker limit doesn't apply to it, so its damage stays modest and a dodge goes through it.
- Hazards hitting enemies makes them something to use, not only avoid. A knockout by a hazard scores for the team but not for a player.
- Hazards must stop when their fight ends, or the "GO" walk could be hit from behind.
- BIG HARV closed the game. With a third level after him, the final boss has to be harder than he is.

## F5. Survival mode (schema v18)

**Recommendation.** Endless, escalating waves with a saved best, using the existing enemies.

**Plan.**

- `settings.survival`: the arena (theme, music, length, props), a starting budget and how fast it grows, the most enemies at once, what each enemy type costs and the wave it first appears in, a boss every so many waves, and the pickups dropped between waves.
- `src/sim/survival.ts` builds wave `n` from a seed: it spends the budget on allowed types, keeping some variety. Pure and tested.
- The scene plays it as a locked one-screen level. Clearing a wave drops its reward, then the next starts after a breather. Every few waves hazards join in.
- One set of lives and no continues. Game over shows the wave reached, score, time and best, kept like F2's bests. A SURVIVAL button on the start menu shows the best.

**Review.**

- Endless, escalating, saved best, existing enemies: covered.
- Growth must not only mean more bodies: the number alive is capped, so later waves bring tougher types and more health.
- Two players: enemy health already scales; the budget doesn't, to avoid doubling up.
- "Level complete" doesn't apply, so nothing in survival may depend on it. Bests save at game over, or on quitting from the pause menu.
- A creator's pack should be able to offer its own survival or none: `enabled` hides the button.

## F6. A choice of fighters (schema v19)

**Recommendation.** For example a quick one and a heavy grappler. Works best after F3.

**Plan.**

- A `fighters` content record. Each has a `name`, `blurb`, and any of the `player` settings it changes (model, colour, health, walk speed, jump, moveset) plus its own grab hold time.
- `settings.player` stays the first fighter, with an optional name. The default pack has ACE (the all-rounder), WREN (quick: less health, faster feet, a fast kick chain and a double-hit air move) and BRUNO (a slow grappler with more health, longer holds and stronger throws).
- The start menu shows a card for each fighter with a live model and simple power, speed and health bars. With two players chosen, each picks one. The pick is remembered in this browser.
- Code reads a player's definition through one helper by slot (`playerDef(slot)`), in place of `config.player`.

**Review.**

- A quick fighter and a heavy grappler: covered, and they have to play differently, not only have other numbers. Each gets its own moves.
- A pack that sets its own `player` would otherwise be offered fighters that ignore it. Fighters are only offered from the pack that defined the active `player`, or from packs loaded after it.
- A player 2 who drops in mid-level hasn't chosen. They get their remembered pick, or the first fighter nobody is using.
- If both players pick the same fighter, player 2 wears the co-op colour.
- Bests from F2 stay per level, not per fighter, but record which fighter set them.

---

## Order and dependencies

F1 to F6 in order, each merged before the next one opens. F3 comes before F4 and F6 because the new bosses and fighters need its models. F5 uses F2's bests and F4's hazards.
