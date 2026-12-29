# CREDITS — أنمي سترايك ٣ ضد ٣

> ملاحظة: الشخصيات نماذج **فان-آرت أنمي** من مستودعات GitHub عامة، مو مرخّصة رسمياً من أصحاب الحقوق. للاستعمال الشخصي/التجريبي؛ لأي نشر تجاري لازم تنشال أو تنبدل بنماذج مرخّصة.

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
