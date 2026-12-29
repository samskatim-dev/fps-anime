# CREDITS — أنمي سترايك ٣ ضد ٣

> ملاحظة: الشخصيات المستعملة حالياً (v0.5e) هي **٦ نماذج جنود مرخّصة CC BY 4.0 من vinish.dev** + مانح حركات Quaternius CC0 — شوف قسم v0.5e بالأسفل. جدول الفان-آرت الأنمي تحت **مهجور وغير مستعمل** (ولا شخصية منه بالـroster).

| # | الشخصية | الملف | المصدر |
|---|---|---|---|
| ١ | ناروتو | `models/naruto.glb` | https://github.com/ricky40043/web-party-games (`frontend/public/character-models/naruto.glb`) |
| ٢ | إيتاتشي | `models/itachi.glb` | https://github.com/fchapoulliep/narutodex3d (`public/models/Itachi Uchiha/Itachi Uchiha.glb`) |
| ٣ | لوفي | `models/luffy.glb` | https://github.com/gryphonagency-ctrl/jeu-gryphon (`combat-goku-luffy-assets/luffy.vrm`) — محسّن عبر `tools/optimize_models.py` |
| ٤ | زورو | `models/zoro.glb` | https://github.com/ricky40043/web-party-games |
| ٥ | غوجو | `models/gojo.glb` | https://github.com/ahmedrty90231-ops/dwada (`satoru_gojo_shinjuku_battle_style_with_rigs.glb`) |
| ٦ | سوكونا | `models/sukuna.glb` | https://github.com/ahmedrty90231-ops/dwada (`sukuna.glb`) |
| ٧ | غوكو | `models/goku.glb` | https://github.com/fmoris/DBZ-D-Chain (`assets/models/goku_zenkai/00_goku0_body.glb`) — محسّن |
| ٨ | فيجيتا | `models/vegeta.glb` | https://github.com/fmoris/DBZ-D-Chain (`assets/models/vegeta_zenkai/07_vegeta1_body.glb`) — محسّن |
| ٩ | تانجيرو | `models/tanjiro.glb` | https://github.com/terri1982/demonslayer-webar (`public/assets/characters/tanjiro.glb`) — محسّن |
| ١٠ | سانجي | `models/sanji.glb` | https://github.com/ricky40043/web-party-games |
| ١١ | أنيا | `models/anya.glb` | https://github.com/ricky40043/web-party-games |
| ١٢ | ريمورو | `models/rimuru.glb` | https://github.com/ricky40043/web-party-games |

## المكتبات والمراجع
- **three.js r128** + **GLTFLoader** — https://threejs.org — MIT.
- **خط Cairo** — Google Fonts — SIL Open Font License.
- **xilinnihao-afk/sandline-threejs-fps** (MIT) — مرجع تصميم الجولات الإقصائية وترتيب أزرار اللمس.
- **luckeyfaraday/threefps** (MIT) و**three.js examples/games_fps** (MIT) — مرجع كونترولر المنظور الأول (كبسولة-انزلاق).
- كل الخرائط والأصوات والـviewmodels مولّدة برمجياً (Canvas/WebAudio) — بلا ملفات خارجية.

## v0.3/v0.4 — أسلحة ومجسمات مرخّصة CC0 (عبر Touhid-HZ/shooter-asset-library)
- **Quaternius Ultimate Guns Pack** (CC0) — ٦ أسلحة GLB: `models/weapons/{rifle,smg,shotgun,sniper,pistol,knife}.glb` (Assault Rifle 2-1، Submachine Gun 1، Shotgun 1، Sniper Rifle 1، Pistol 1، Bayonet).
- **Kenney Factory / Retro Urban / Survival** (CC0) و**Quaternius Sci-Fi Essentials Kit** (CC0) — ١٢ مجسم ديكور في `models/props/`: factory_box_{large,small,wide,long}، factory_cone، scifi_{shelves,locker,crate,barrel}، urban_{pallet,dumpster}، survival_workbench.
- المستودع الوسيط: https://github.com/Touhid-HZ/shooter-asset-library (ATTRIBUTION.md يوثّق كل حزمة ومؤلفها).


## v0.5 — شخصيات وحركة واقعية
- **Quaternius — Universal Base Characters** (Superhero_Male_FullBody و Superhero_Female_FullBody) — CC0، عبر مرآة GitHub: `NafisRayan/Animate-Rigged-Humanoid-No-Blender` (test/human_male.glb و test/human_female.glb — مدموجين مع الكليبات).
- **Quaternius — Universal Animation Library 1 & 2 (UAL1/UAL2)** — CC0 (٨٦ كليب حركة لكل شخصية: idle/walk/run/jump/crouch/attack/hit/death…)، مدموجة في نفس الملفات.


## v0.5e — أوبريترز بزيّ تكتيكي كامل (مرخّص، ٢٩/١٢/٢٠٢٦)
**الجنود الستة — CC BY 4.0 — من vinish.dev (https://vinish.dev/free-3d-models/soldiers/)**
- «Infantry Soldier» by vinish.dev — `models/op_infantry.glb` (الكابتن) — مخفّض ٥١٢ للخامات ومضغوط الكليبات (تغيير بالملف: resize + compression).
- «Desert Soldier» by vinish.dev — `models/op_desert.glb` (الشبح).
- «Military Pilot» by vinish.dev — `models/op_pilot.glb` (الأفعى).
- «Tank Crewman» by vinish.dev — `models/op_tank.glb` (الدبّ).
- «Jungle Scout» by vinish.dev — `models/op_jungle.glb` (الصقر).
- «Combat Medic» by vinish.dev — `models/op_medic.glb` (المسعف).
- الترخيص: Creative Commons Attribution 4.0 — https://creativecommons.org/licenses/by/4.0/ — الاستعمال التجاري مسموح مع ذكر المصنّف. كل ملف GLB فيه `asset.copyright` بنفس سطر الكريدي.
- كل نموذج: ١٥–١٨ ألف مثلث، ~١–١٫٥ ميغا، هيكل واحد ١٧ عظمة، حركات أصلية Idle/Walk/Run.

**مانح الحركات (ما بينعرض)** — Quaternius Universal Base Characters + Universal Animation Library 1+2 (CC0) عبر `NafisRayan/Animate-Rigged-Humanoid-No-Blender` (test/human_male.glb) → `models/donor.glb` (مضغوط لـ ١٥ كليب: Idle/Walk/Jog/Sprint/Jump×3/Crouch×2/Pistol_Shoot/Aim/Reload/Hit/Death/Roll).
كليبات المانح (shoot/death/hit/jump/fall/land/crouch/crouchWalk/sprint/aim/reload) تُعاد استهدافها على هيكل الجنود وقت التحميل عبر `js/anim.js` (bakeClip).
