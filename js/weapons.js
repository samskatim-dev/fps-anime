// تعريف الأسلحة — كل القيم بالوحدات الدولية (متر/ثانية/درجات)
window.WEAPONS = {
  rifle: {
    id: 'rifle', ar: 'بندقية هجومية', code: 'M4-A1', slot: 1,
    dmg: 27, headMul: 2.2, rpm: 600, auto: true, mag: 30, reserve: 120, reload: 2.2,
    spread: 0.55, moveSpread: 1.0, bloom: 0.16, maxBloom: 1.6, recoilPitch: 0.58, recoilYaw: 0.26,
    range: 90, falloff: [22, 55, 0.6], pellets: 1, zoom: 1.35, sfx: 'rifle', kick: 0.045, price: 2700
  },
  smg: {
    id: 'smg', ar: 'رشاش خفيف', code: 'MP-9', slot: 1,
    dmg: 17, headMul: 2.0, rpm: 820, auto: true, mag: 32, reserve: 128, reload: 1.8,
    spread: 0.85, moveSpread: 0.7, bloom: 0.14, maxBloom: 1.9, recoilPitch: 0.34, recoilYaw: 0.3,
    range: 60, falloff: [12, 32, 0.5], pellets: 1, zoom: 1.2, sfx: 'smg', kick: 0.03, price: 1500
  },
  shotgun: {
    id: 'shotgun', ar: 'شوزن', code: 'M-12', slot: 1,
    dmg: 11, headMul: 1.6, rpm: 75, auto: false, mag: 6, reserve: 30, reload: 2.6,
    spread: 3.4, moveSpread: 0.4, bloom: 0.5, maxBloom: 1.2, recoilPitch: 2.3, recoilYaw: 0.5,
    range: 34, falloff: [7, 18, 0.3], pellets: 8, zoom: 1.1, sfx: 'shotgun', kick: 0.09, price: 1200
  },
  sniper: {
    id: 'sniper', ar: 'قنّاصة', code: 'AWM', slot: 1,
    dmg: 105, headMul: 2.5, rpm: 44, auto: false, mag: 5, reserve: 25, reload: 2.9,
    spread: 0.08, moveSpread: 2.2, bloom: 0.4, maxBloom: 1.0, recoilPitch: 3.4, recoilYaw: 0.5,
    range: 200, falloff: [120, 200, 0.85], pellets: 1, zoom: 2.6, scope: true, sfx: 'sniper', kick: 0.13, price: 4750
  },
  pistol: {
    id: 'pistol', ar: 'مسدس', code: 'G-17', slot: 2,
    dmg: 24, headMul: 2.0, rpm: 400, auto: false, mag: 12, reserve: 60, reload: 1.4,
    spread: 0.5, moveSpread: 0.5, bloom: 0.28, maxBloom: 1.4, recoilPitch: 0.95, recoilYaw: 0.3,
    range: 50, falloff: [16, 36, 0.55], pellets: 1, zoom: 1.15, sfx: 'pistol', kick: 0.055, price: 500
  },
  knife: {
    id: 'knife', ar: 'سكين', code: 'K-9', slot: 3,
    melee: true, dmg: 55, headMul: 1.0, rpm: 130, auto: true, mag: Infinity, reserve: 0, reload: 0,
    spread: 0, moveSpread: 0, bloom: 0, maxBloom: 0, recoilPitch: 0.2, recoilYaw: 0.1,
    range: 2.4, falloff: [99, 99, 1], pellets: 1, zoom: 1, sfx: 'knife', kick: 0.06
  }
};

window.WEAPON_ORDER = ['rifle', 'smg', 'shotgun', 'sniper', 'pistol', 'knife'];

// القنابل اليدوية (v0.2)
window.GRENADES = {
  he: {
    id: 'he', ar: 'قنبلة يدوية', short: 'HE', price: 300, max: 2,
    fuse: 2.3, radius: 7.0, dmg: 135, throwV: 13.5, bounce: 0.38
  },
  flash: {
    id: 'flash', ar: 'فلاش', short: 'F', price: 200, max: 2,
    fuse: 1.8, radius: 13.0, dmg: 0, throwV: 14.5, bounce: 0.42
  }
};

// متجر ما بين الجولات (اقتصاد v0.2)
window.SHOP = [
  { id: 'rifle',   kind: 'weapon', ar: 'M4-A1',       sub: 'سلاح الشخصية (ثابت)', price: 2700, icon: '🔫' },
  { id: 'smg',     kind: 'weapon', ar: 'MP-9',        sub: 'سلاح الشخصية (ثابت)', price: 1500, icon: '🔫' },
  { id: 'shotgun', kind: 'weapon', ar: 'M-12',        sub: 'سلاح الشخصية (ثابت)', price: 1200, icon: '🔫' },
  { id: 'sniper',  kind: 'weapon', ar: 'AWM',         sub: 'سلاح الشخصية (ثابت)', price: 4750, icon: '🎯' },
  { id: 'armor',   kind: 'armor',  ar: 'درع',         sub: '+١٠٠ درع',      price: 650,  icon: '🛡️' },
  { id: 'he',      kind: 'nade',   ar: 'قنبلة HE',    sub: 'أقصى ٢',        price: 300,  icon: '💣' },
  { id: 'flash',   kind: 'nade',   ar: 'فلاش',        sub: 'أقصى ٢',        price: 200,  icon: '✨' }
];
