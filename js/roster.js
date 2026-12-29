// v0.5e — فرقة عمليات (٣ ضد ٣) بزيّ تكتيكي كامل: موديلات جندي جاهزة مرخّصة CC BY 4.0 من vinish.dev (ثابتة الشكل واللبس)
// كل النماذج على نفس الهيكل (١٧ عظمة) وعليها Idle/Walk/Run أصلية؛ باقي الحركات (shoot/death/hit/jump/crouch/...) تنخبز وقت التحميل من المانح models/donor.glb (Quaternius UAL، CC0)
window.ROSTER = [
  { id: 'captain', ar: 'الكابتن', en: 'Captain', tag: 'قائد الفرقة', url: 'models/op_infantry.glb', model: 'infantry',
    color: '#3aa8ff', speed: 1.00, hp: 100, weapon: 'rifle', perk: 'توازن كامل — بنية جسديّة متوازنة' },
  { id: 'ghost',   ar: 'الشبح',   en: 'Ghost',   tag: 'قنّاص',        url: 'models/op_desert.glb',   model: 'desert',
    color: '#8a96a8', speed: 1.06, hp: 95,  weapon: 'sniper', perk: 'حركة +٢٪ وتبريد أسرع للقنّاصة', reloadMul: 0.85 },
  { id: 'viper',   ar: 'الأفعى',  en: 'Viper',   tag: 'اقتحام',       url: 'models/op_pilot.glb',    model: 'pilot',
    color: '#e0a800', speed: 1.12, hp: 100, weapon: 'smg', perk: 'أسرع وانحناء أسرع بالاقتحام' },
  { id: 'tank',    ar: 'الدبّ',   en: 'Tank',    tag: 'خطّ أول',      url: 'models/op_tank.glb',     model: 'tank',
    color: '#ff5647', speed: 0.94, hp: 130, weapon: 'shotgun', perk: 'صحة +٣٠ — هجوم قريب', hitScale: 1.05 },
  { id: 'falcon',  ar: 'الصقر',   en: 'Falcon',  tag: 'دعم وميدى',    url: 'models/op_jungle.glb',   model: 'jungle',
    color: '#4fd18b', speed: 1.00, hp: 100, weapon: 'rifle', perk: 'انتشار أقل ٣٠٪', spreadMul: 0.7 },
  { id: 'medic',   ar: 'المسعف',  en: 'Medic',   tag: 'استطلاع',      url: 'models/op_medic.glb',    model: 'medic',
    color: '#b48cff', speed: 1.04, hp: 110, weapon: 'pistol', perk: 'تبديل أسرع ٤٠٪ وهدف أصغر', swapMul: 0.6, hitScale: 0.92 }
];
