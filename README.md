# VKS On-Call

**Play: https://chrisgreene.github.io/vcap-vks-quest/**

A browser game for reviewing the VCAP-VCF VKS (3V0-24.25) practice question bank: all 233 items, in all seven exam item types.

You are the on-call platform engineer for a VMware Cloud Foundation fleet. Every page is an incident, and each incident is one practice item. A wrong answer costs cluster health (−20, or −30 on a boss incident). Right answers in a row build a score multiplier up to ×4, and every 5 in a row restores some health. Each exam section is a shift that ends in a Sev-1 boss: up to three multi-step incidents in a row. Get them all right for +25 health and +500 points. The run ends in an outage when health reaches zero.

![Start screen](screenshots-final/01-start-screen.png)

## Modes
- **Campaign**: five shifts sized like the real 60-item exam (5/11/9/26/9 by section). Incidents you haven't seen come first, then ones you missed, so repeated runs cover the whole bank.
- **Full audit**: every item that matches the filters, shift by shift. With no filters that's all 233.
- **Postmortem**: only the items you got wrong the last time you saw them.
- **Filters**: section, objective (full exam-guide wording), and item type. **Gentle mode** halves damage.
- **Run diagnostics**: 3 hint tokens per run. A hint strikes out wrong choices or places one piece. A hinted correct answer scores half.

Progress (seen, right, or missed) and your last five results are saved in your browser's localStorage.

## Item types
| Exam type | How it plays |
|---|---|
| Multiple choice | Pick one lettered option (or press 1–9) |
| Multiple selection | Toggle the options; the prompt says how many |
| Build list | Drag steps into "Your order", or tap to append, then reorder with ↑ ↓ ✕ |
| Matching | Drag each answer onto a slot, or tap an answer and then a slot |
| Drag and drop | Drag each item into a category, or tap an item and then a category |
| Hot area | Click the line or lines in a numbered code or YAML exhibit |
| Point and click | Click the right control on a mock vSphere Client screen |

After every answer you see the verdict, your answer, the correct answer, the explanation, and the course source with its objective.

Keys: Enter starts, submits, and goes to the next incident. 1–9 picks a choice. P or Esc pauses.

## Layout
- `game/`: the static game (no build step). The rules are in `game/sim.js`, the UI is in `game/main.js`, and `game/data/bank.js` is generated from `source/question-bank.json` by `tools/build-data.mjs`.
- `ga.json`, `requirements.json`, `design/knowledge.json`: the game manifest, requirements, and deciding rules, in the layout used by [Game-Anything](https://github.com/Game-Anything/Game-Anything).
- `tools/check-bank.mjs`: checks that all 233 IDs ship unchanged, that every answer key grades correct, that wrong responses grade wrong, and that every item can be reached.
- `tools/play-verify.mjs`: a headless Chrome play-through covering start, pause and play again, each item type played with real clicks and drags, all 233 graded through the UI, and the mobile layout. It saves screenshots to `screenshots-final/`.

```sh
cd tools && npm install && cd ..
node tools/check-bank.mjs && node tools/play-verify.mjs
```

## Disclaimer
This is an unofficial study aid, not affiliated with Broadcom or VMware. The questions are original practice items written from course materials. They are not real exam questions.
