# RESEARCH — مصادر GitHub المفيدة لـ fps-anime (٢٩/١٢/٢٠٢٦)

جرد للمصادر المرخّصة اللي استعملناها فعلاً بالمشروع، واللي لسا مرشّحة للتقييم.
القاعدة: ناخد الأصول الجاهزة المرخّصة (CC0 / MIT) اللي بتعطي نتيجة أقوى من الكود من الصفر، وبس بعد التأكد من الترخيص ومن جودة الأصل.

## ١) مستخدمة فعلاً في اللعبة

| المصدر | الترخيص | شو أخدنا منه | وين مستعمل |
|---|---|---|---|
| `Touhid-HZ/shooter-asset-library` | CC0 لكل الأصول (موثّق بـ`ATTRIBUTION.md` بالمستودع) + ~٣٣٠٩ مجسم | مستودع وسيط لمجسمات Kenney وQuaternius | `assets.json` |
| ↳ **Quaternius Ultimate Guns Pack** | CC0 | ٦ أسلحة GLB: Assault Rifle 2-1، Submachine Gun 1، Shotgun 1، Sniper Rifle 1، Pistol 1، Bayonet | v0.3 — `models/weapons/*.glb` (viewmodel + سلاح بيد البوتات) |
| ↳ **Kenney Factory** | CC0 | صناديق مصنع (كبيرة/صغيرة/عريضة/طويلة) + مخروط ×٢ | v0.4 — `models/props/factory_*.glb` |
| ↳ **Quaternius Sci-Fi Essentials Kit** | CC0 | رفوف، خزانة، صندوق، برميل | v0.4 — `models/props/scifi_*.glb` |
| ↳ **Kenney Retro Urban** | CC0 | منصّة تحميل (pallet) + حاوية نفايات | v0.4 — `models/props/urban_*.glb` |
| ↳ **Kenney Survival** | CC0 | طاولة عمل | v0.4 — `models/props/survival_workbench.glb` |
| **three.js r128 + GLTFLoader** | MIT | المحرّك + تحميل GLB | `lib/` |
| **`xilinnihao-afk/sandline-threejs-fps`** | MIT | مرجع تصميم الجولات الإقصائية وترتيب أزرار اللمس | مرجع تصميم (بلا كود منسوخ) |
| **`luckeyfaraday/threefps`** و**three.js examples/games_fps** | MIT | مرجع كونترولر المنظور الأول (انزلاق-تصادم) | مرجع تصميم |
| **`samskatim-dev/chars`** (مستودعنا) | — | استضافة `three.min.js` + `GLTFLoader.js` للتنزيل | `assets.json` → `lib/` |

### شخصيات أنمي (فان-آرت — للاستعمال الشخصي/التجريبي فقط)
- `ricky40043/web-party-games` — naruto, zoro, sanji, anya, rimuru
- `fchapoulliep/narutodex3d` — itachi
- `gryphonagency-ctrl/jeu-gryphon` — luffy (VRM، محسّن بـ`tools/optimize_models.py`)
- `ahmedrty90231-ops/dwada` — gojo, sukuna
- `fmoris/DBZ-D-Chain` — goku, vegeta (محسّنين)
- `terri1982/demonslayer-webar` — tanjiro (rigged + ٢٢ أنيميشن، محسّن)

هاد النماذج **مو مرخّصة** من أصحاب الحقوق؛ لأي نشر تجاري لازم تنشال أو تنبدل بنماذج مرخّصة.

## ٢) مرشّحون للتقييم (ما دخلوا بعد)

- **Kenney** (kenney.nl) — حزم CC0: Blaster Kit، Tower Defense، City Kit، Particle Pack. مفيدين لأسلحة إضافية، مبانٍ، ومؤثرات (مuzzle/انفجار).
- **Quaternius** (quaternius.com) — CC0: Animated Characters (شخصيات بأنيميشنات جاهزة بديلة عن الفان-آرت لو بدنا نشر تجاري)، Nature/Factory/Sci-Fi kits.
- **KayKit** (Kay Lousberg) — CC0: Knight, Mage, Rogue, Barbarian, Skeletons (مجسمات منخفضة-المضلّعات مع أنيميشنات قتال).
- **three.js examples** — MIT: `RoomEnvironment` (IBL جاهز)، `OutlineEffect` (لوك أنمي)، `EffectComposer` (Bloom/AA)، `Sky`.
- **glTF-Transform / gltfpack** — MIT: تصغير GLB (Draco/meshopt) إذا كبرت المجسمات على الموبايل.
- **Poly Pizza / Sketchfab CC0** — فلاتر مجسمات CC0 إضافية (بدها تنزيل يدوي وفحص ترخيص كل ملف).

كل مرشّح لازم يمرق بنفس الفحص: الترخيص، حجم الملف، عدد المضلّعات، ووضعه بمكانه بالخريطة قبل الدمج.

## ٣) الأدوات الداخلية

- `tools/fetch_assets.mjs` — تنزيل كل الأصول من `assets.json` (lib/models/weapons/props) مع فحص ترويسة GLB وإعادة محاولة.
- `tools/optimize_models.py` — تحسين نماذج VRM الخام (luffy/goku/vegeta/tanjiro).
- `tools/probe_models.mjs` — تقرير الأنيميشنات/المضلّعات/الأحجام → `models/_probe.json`.
- `tools/game_test.mjs` — ٧٦+ فحص متصفح آلي (لمس + كيبورد + جولات + أداء) → `test_summary.json` + `shots/`.

## ٤) دروس مستفادة

- تنزيل GLB مرخّص جاهز أرخص وأجمل من توليده بالكود، بشرط تطبيع الارتفاع من `Box3` وتسجيل التصادم يدوياً بـ`world.colliders`.
- مجسمات الديكور الصغيرة بلا تصادم أفضل (الكون/الإطار فقط)، والكبيرة AABB بارتفاع المجسم.
- أي أصل جديد ينضاف لـ`assets.json` وبس، والـworkflow ينزّله ويتحقّق منه بالفحص الآلي.
