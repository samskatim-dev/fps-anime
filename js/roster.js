// v0.5 — فرقة عمليات (أوبريترز) واقعية: Quaternius Universal Base Characters (CC0) بكليبات الحركية الكاملة (UAL)
// ٦ شخصيات بشرية واقعية — لكل واحدة سلاحها الأساسي وميزتها ولبسها التكتيكي (خوذة + سترة)
window.ROSTER = [
  { id: 'captain', ar: 'الكابتن', en: 'Captain', tag: 'قائد الفرقة', url: 'models/operator_m.glb', model: 'm',
    color: '#3aa8ff', speed: 1.00, hp: 100, weapon: 'rifle', perk: 'توازن كامل — بندقية هجومية',
    helmet: '#2f3742', vest: '#39424e' },
  { id: 'ghost',   ar: 'الشبح',   en: 'Ghost',   tag: 'قنّاص',        url: 'models/operator_m.glb', model: 'm',
    color: '#8a96a8', speed: 1.06, hp: 95,  weapon: 'sniper', perk: 'حركة +٦٪ وتعبئة أسرع ١٥٪', reloadMul: 0.85,
    helmet: '#20262e', vest: '#2a3038' },
  { id: 'viper',   ar: 'الأفعى',  en: 'Viper',   tag: 'اقتحام',       url: 'models/operator_f.glb', model: 'f',
    color: '#e0a800', speed: 1.12, hp: 100, weapon: 'smg', perk: 'أسرع واحدة بالفريق',
    helmet: '#3a3320', vest: '#4a4020' },
  { id: 'tank',    ar: 'الدبّ',   en: 'Tank',    tag: 'خطّ أول',      url: 'models/operator_m.glb', model: 'm',
    color: '#ff5647', speed: 0.94, hp: 130, weapon: 'shotgun', perk: 'صحة +٣٠ — هجوم قريب',
    helmet: '#3d2a24', vest: '#4a2f28', hitScale: 1.05 },
  { id: 'falcon',  ar: 'الصقر',   en: 'Falcon',  tag: 'دعم ومدى',     url: 'models/operator_f.glb', model: 'f',
    color: '#4fd18b', speed: 1.00, hp: 100, weapon: 'rifle', perk: 'انتشار أقل ٣٠٪', spreadMul: 0.7,
    helmet: '#243a2e', vest: '#2c4436' },
  { id: 'medic',   ar: 'المسعف',  en: 'Medic',   tag: 'استطلاع',      url: 'models/operator_f.glb', model: 'f',
    color: '#b48cff', speed: 1.04, hp: 110, weapon: 'pistol', perk: 'تبديل أسرع ٤٠٪ وهدف أصغر', swapMul: 0.6, hitScale: 0.92,
    helmet: '#31294a', vest: '#3a3056' }
];
