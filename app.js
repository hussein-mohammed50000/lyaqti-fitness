'use strict';
// ---------- storage (same key as v1 so old data is kept) ----------
const KEY = 'fit.v1';
const defaults = () => ({ settings: { kcal: 2650, protein: 130 }, profile: null, meals: [], weights: [], workouts: [], split: { id: 'ppl', idx: 0 } });
let S;
try { S = Object.assign(defaults(), JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { S = defaults(); }
const save = () => localStorage.setItem(KEY, JSON.stringify(S));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

let dbp;
function db() {
  if (!dbp) dbp = new Promise((res, rej) => {
    const r = indexedDB.open('fit-photos', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('photos', { keyPath: 'id' });
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbp;
}
async function tx(mode, fn) {
  const d = await db();
  return new Promise((res, rej) => {
    const t = d.transaction('photos', mode);
    const out = fn(t.objectStore('photos'));
    t.oncomplete = () => res(out && out.result !== undefined ? out.result : undefined);
    t.onerror = () => rej(t.error);
  });
}
const photoAll = () => tx('readonly', s => s.getAll());
const photoPut = p => tx('readwrite', s => s.put(p));
const photoDel = id => tx('readwrite', s => s.delete(id));

// ---------- helpers ----------
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const iso = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const today = () => iso(new Date());
const parse = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return iso(d); };
const num = v => { const n = parseFloat(String(v).replace(',', '.').replace(/[٠-٩]/g, c => '٠١٢٣٤٥٦٧٨٩'.indexOf(c))); return isFinite(n) ? n : NaN; };
const fmtDate = s => parse(s).toLocaleDateString('ar-EG', { weekday: 'short', day: 'numeric', month: 'short' });
const r1 = n => Math.round(n * 10) / 10;
const ar = n => Number(n).toLocaleString('ar-EG');
function toast(t) { const e = document.createElement('div'); e.className = 'toast'; e.textContent = t; document.body.appendChild(e); setTimeout(() => e.remove(), 2200); }
const IC = {
  today: '<path d="M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  weight: '<path d="M4 20h16M6 16l4-5 3 3 5-7"/>',
  photos: '<rect x="3" y="5" width="18" height="15" rx="3"/><circle cx="12" cy="12.5" r="3.5"/><path d="M8 5l1.5-2h5L16 5"/>',
  progress: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  me: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/>',
  food: '<path d="M7 3v8a2 2 0 0 0 2 2v8M11 3v8M7 7h4M17 3c-2 2-3 5-3 8h3v10"/>',
  dumb: '<path d="M6 7v10M3 9v6M18 7v10M21 9v6M6 12h12"/>',
  bolt: '<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>',
  shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/>'
};
IC.home = IC.today; IC.work = IC.dumb;
IC.chat='<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/>';
const svg = k => `<svg viewBox="0 0 24 24">${IC[k]}</svg>`;

// ---------- profile + calorie math ----------
const ACT = {
  1: { f: 1.2, t: 'قليل الحركة', s: 'مكتبي ومفيش تمرين' },
  2: { f: 1.375, t: 'خفيف', s: 'تمرين 1-2 يوم' },
  3: { f: 1.55, t: 'متوسط', s: 'تمرين 3-5 أيام' },
  4: { f: 1.725, t: 'عالي', s: 'تمرين 6-7 أيام' },
  5: { f: 1.9, t: 'شديد جدا', s: 'تمرين مرتين يوميا أو شغل بدني' }
};
const GOALS = {
  bulk: { t: 'زيادة وزن وعضل', paces: [250, 400, 550], pt: ['خفيفة', 'متوسطة', 'قوية'], g: 1.8, def: 0 },
  keep: { t: 'تثبيت الوزن', paces: [0], pt: ['ثابت'], g: 1.6, def: 0 },
  cut: { t: 'تنشيف / خسارة دهون', paces: [-300, -450, -600], pt: ['هادئة', 'متوسطة', 'سريعة'], g: 2.0, def: 0 }
};
const LEVELS = { b: 'مبتدئ', m: 'متوسط', a: 'متقدم' };
function curWeight() {
  const ws = [...S.weights].sort((a, b) => a.date.localeCompare(b.date));
  return ws.length ? ws[ws.length - 1].kg : (S.profile ? S.profile.weight : 70);
}
function calc(p, w) {
  w = w || p.weight;
  const bmr = 10 * w + 6.25 * p.height - 5 * p.age + (p.sex === 'm' ? 5 : -161);
  const tdee = bmr * ACT[p.act].f;
  const G = GOALS[p.goal], adj = G.paces[Math.min(p.pace, G.paces.length - 1)];
  const kcal = Math.round((tdee + adj) / 10) * 10;
  const protein = Math.round(w * G.g);
  const fat = Math.round(w * 0.9);
  const carbs = Math.max(0, Math.round((kcal - protein * 4 - fat * 9) / 4));
  return { bmr: Math.round(bmr), tdee: Math.round(tdee), adj, kcal, protein, fat, carbs, w };
}
function targets() {
  if (!S.profile) return { kcal: S.settings.kcal, protein: S.settings.protein, fat: 0, carbs: 0 };
  const c = calc(S.profile, curWeight());
  if (S.profile.ovK) c.kcal = S.profile.ovK;
  if (S.profile.ovP) c.protein = S.profile.ovP;
  if (S.profile.ovK || S.profile.ovP) c.carbs = Math.max(0, Math.round((c.kcal - c.protein * 4 - c.fat * 9) / 4));
  return c;
}
function explain(p, w) {
  const c = calc(p, w), G = GOALS[p.goal];
  return `BMR = 10×${w} + 6.25×${p.height} − 5×${p.age} ${p.sex === 'm' ? '+ 5' : '− 161'} = ${c.bmr}
TDEE = ${c.bmr} × ${ACT[p.act].f} = ${c.tdee}
Target = ${c.tdee} ${c.adj >= 0 ? '+' : '−'} ${Math.abs(c.adj)} = ${c.kcal} kcal
Protein = ${w} × ${G.g} g = ${c.protein} g`;
}

// ---------- onboarding ----------
let ob = null, obStep = 0;
function startOb(edit) {
  const p = S.profile;
  ob = p ? { ...p } : { name: '', sex: 'm', age: '', height: '', weight: '', act: 3, level: 'm', goal: 'bulk', pace: 0 };
  ob.edit = !!edit; obStep = 0; renderOb();
}
const seg = (name, opts, cur) => `<div class="seg" data-seg="${name}">${opts.map(o => `<button type="button" data-v="${o.v}" class="${String(cur) === String(o.v) ? 'on' : ''}">${o.t}${o.s ? `<small>${o.s}</small>` : ''}</button>`).join('')}</div>`;
function renderOb() {
  document.body.classList.add('onb');
  $('#hdr').style.display = 'none'; $('#tabs').style.display = 'none';
  const dots = `<div class="dots">${[0, 1, 2, 3].map(i => `<i class="${i <= obStep ? 'on' : ''}"></i>`).join('')}</div>`;
  let h = '';
  if (obStep === 0) h = `<div class="logo">${svg('bolt')}</div><h1 style="text-align:center">أهلا بيك في Shinigami</h1>
    <p class="lead" style="text-align:center">هنسأل كام سؤال بسيط عشان نحسبلك السعرات والبروتين على جسمك إنت، مش رقم ثابت.</p>
    <label class="f">اسمك (اختياري)</label><input id="o_name" value="${esc(ob.name || '')}" placeholder="اكتب اسمك">
    <label class="f">النوع</label>${seg('sex', [{ v: 'm', t: 'ذكر' }, { v: 'f', t: 'أنثى' }], ob.sex)}
    <div class="row"><div><label class="f">السن</label><div class="unit"><input id="o_age" inputmode="numeric" value="${ob.age}" placeholder="مثلا: 30"><span>سنة</span></div></div>
    <div><label class="f">الطول</label><div class="unit"><input id="o_h" inputmode="decimal" value="${ob.height}" placeholder="مثلا: 165"><span>سم</span></div></div></div>
    <label class="f">وزنك الحالي</label><div class="unit"><input id="o_w" inputmode="decimal" value="${ob.weight}" placeholder="مثلا: 65"><span>كجم</span></div>`;
  else if (obStep === 1) h = `<h1>نشاطك اليومي</h1><p class="lead">اختار الأقرب لحياتك الأسبوعية (شغلك + التمرين).</p>
    ${seg('act', Object.entries(ACT).map(([k, a]) => ({ v: k, t: a.t, s: a.s })), ob.act)}
    <label class="f">مستواك في التمرين</label>${seg('level', Object.entries(LEVELS).map(([k, t]) => ({ v: k, t })), ob.level)}`;
  else if (obStep === 2) h = `<h1>هدفك</h1><p class="lead">ده بيحدد هنزود أو ننقص كام سعر عن احتياجك.</p>
    ${seg('goal', Object.entries(GOALS).map(([k, g]) => ({ v: k, t: g.t })), ob.goal)}
    ${GOALS[ob.goal].paces.length > 1 ? `<label class="f">سرعة التغيير</label>${seg('pace', GOALS[ob.goal].paces.map((a, i) => ({ v: i, t: GOALS[ob.goal].pt[i], s: (a > 0 ? '+' : '−') + Math.abs(a) + ' سعر' })), ob.pace)}` : ''}
    <div class="note">للزيادة النضيفة ابدأ بـ "خفيفة" أو "متوسطة". الزيادة السريعة بتزود دهون أكتر.</div>`;
  else { const c = calc(ob, num(ob.weight)); h = `<h1>أهدافك جاهزة</h1><p class="lead">محسوبة بمعادلة Mifflin-St Jeor على بياناتك.</p>
    <div class="card hero"><div class="mut">سعراتك اليومية</div><div class="big">${ar(c.kcal)} <span style="font-size:16px">سعر</span></div>
    <div class="macros" style="margin-top:12px"><div class="mac"><b>${ar(c.protein)} جم</b><span class="mut">بروتين</span></div><div class="mac"><b>${ar(c.carbs)} جم</b><span class="mut">كارب</span></div><div class="mac"><b>${ar(c.fat)} جم</b><span class="mut">دهون</span></div></div></div>
    <div class="card"><div class="mut">الحساب</div><div class="formula">${esc(explain(ob, num(ob.weight)))}</div>
    <div class="note">البروتين ${GOALS[ob.goal].g} جم لكل كجم، والدهون 0.9 جم لكل كجم، والباقي كارب. لو الميزانية مش مكفية ممكن تقلل السعرات بعدين من تبويب "أنا".</div></div>`; }
  $('#app').innerHTML = `<div class="ob">${dots}${h}<div class="row" style="margin-top:20px">${obStep > 0 ? '<button class="btn sec" id="obBack">رجوع</button>' : (ob.edit ? '<button class="btn sec" id="obCancel">إلغاء</button>' : '')}<button class="btn" id="obNext">${obStep === 3 ? 'ابدأ' : 'التالي'}</button></div></div>`;
  document.querySelectorAll('[data-seg]').forEach(g => g.querySelectorAll('button').forEach(b => b.onclick = () => {
    const k = g.dataset.seg; ob[k] = (k === 'act' || k === 'pace') ? Number(b.dataset.v) : b.dataset.v;
    if (k === 'goal') ob.pace = 0; grabOb(); renderOb();
  }));
  if ($('#obBack')) $('#obBack').onclick = () => { grabOb(); obStep--; renderOb(); };
  if ($('#obCancel')) $('#obCancel').onclick = () => { ob = null; document.body.classList.remove('onb'); showShell(); render(); };
  $('#obNext').onclick = () => {
    grabOb();
    if (obStep === 0) {
      const a = num(ob.age), h = num(ob.height), w = num(ob.weight);
      if (!(a >= 12 && a <= 90)) return toast('اكتب سن صحيح');
      if (!(h >= 120 && h <= 230)) return toast('اكتب الطول بالسنتيمتر');
      if (!(w >= 30 && w <= 250)) return toast('اكتب الوزن بالكيلو');
    }
    if (obStep < 3) { obStep++; renderOb(); window.scrollTo(0, 0); return; }
    const old = S.profile || {};
    S.profile = { name: ob.name.trim(), sex: ob.sex, age: num(ob.age), height: num(ob.height), weight: num(ob.weight), act: ob.act, level: ob.level, goal: ob.goal, pace: ob.pace, ovK: old.ovK || 0, ovP: old.ovP || 0 };
    if (!S.weights.some(x => x.date === today()) && !(S.weights.length && ob.edit)) S.weights.push({ id: uid(), date: today(), kg: S.profile.weight });
    save(); ob = null; document.body.classList.remove('onb'); showShell(); tab = 'home'; render(); window.scrollTo(0, 0);
  };
}
function grabOb() {
  if (obStep === 0 && $('#o_age')) { ob.name = $('#o_name').value; ob.age = $('#o_age').value; ob.height = $('#o_h').value; ob.weight = $('#o_w').value; }
}

// ---------- presets ----------
const MEALT = ['فطار', 'غداء', 'عشا', 'سناك'];
const FOODS = [
  ['رز مطبوخ (كوب)', 205, 4, 45, 0.5], ['صدر فراخ (150 جم)', 250, 46, 0, 6], ['بيضة', 70, 6, 0.6, 5], ['فول (طبق)', 220, 12, 30, 5], ['عدس (طبق)', 230, 16, 40, 1],
  ['تونة (علبة)', 130, 28, 0, 2], ['لبن (كوب)', 150, 8, 12, 8], ['زبادي (علبة)', 100, 6, 8, 4], ['مكرونة (طبق)', 300, 10, 60, 2], ['عيش بلدي (رغيف)', 250, 8, 50, 1.5],
  ['موزة', 105, 1, 27, 0.4], ['بطاطس (حبة)', 130, 3, 30, 0.2], ['فول سوداني (30 جم)', 170, 7, 5, 14], ['شوفان (50 جم)', 190, 7, 32, 3.5], ['كبدة (100 جم)', 175, 26, 4, 6]
];
const EXG = {
  'صدر': ['بنش برس', 'بنش مائل دامبل', 'فلاي', 'ضغط (Push-up)', 'ديبس'],
  'ضهر': ['سحب أمامي (لات)', 'تجديف بار', 'تجديف كابل', 'ديدلفت', 'سحب ضيق'],
  'رجل': ['سكوات', 'ليج برس', 'رومانيان ديدلفت', 'ليج كيرل', 'سمانة'],
  'كتف': ['ضغط كتف دامبل', 'رفرفة جانبي', 'رفرفة خلفي', 'ضغط كتف بار'],
  'دراع': ['باي بار', 'باي دامبل', 'تراي كابل', 'ضغط فرنسي', 'هامر']
};
Object.assign(EXG, {
  'باي': ['باي بار', 'باي دامبل', 'هامر', 'باي كابل'],
  'تراي': ['تراي كابل', 'ضغط فرنسي', 'ديبس', 'تراي دامبل خلف الراس'],
  'بطن': ['كرانش', 'رفع رجل', 'بلانك', 'كرانش كابل'],
  'رجل أمامي': ['سكوات', 'ليج برس', 'ليج إكستنشن', 'لانجز'],
  'رجل خلفي': ['رومانيان ديدلفت', 'ليج كيرل', 'هيب ثرست', 'سمانة']
});
const SPLITS = {
  ppl: { t: 'Push / Pull / Legs', s: 'دفع، سحب، رجل بالدور', d: [['Push', ['صدر', 'كتف', 'تراي']], ['Pull', ['ضهر', 'باي']], ['Legs', ['رجل', 'بطن']]] },
  arnold: { t: 'Arnold Split', s: 'صدر وضهر، كتف ودراع، رجل', d: [['صدر وضهر', ['صدر', 'ضهر']], ['كتف ودراع', ['كتف', 'باي', 'تراي']], ['رجل وبطن', ['رجل', 'بطن']]] },
  ul: { t: 'Upper / Lower', s: 'جسم علوي وسفلي بالتبادل', d: [['Upper علوي', ['صدر', 'ضهر', 'كتف', 'باي', 'تراي']], ['Lower سفلي', ['رجل', 'بطن']]] },
  fb: { t: 'Full Body', s: 'الجسم كله في كل تمرينة', d: [['Full Body', ['صدر', 'ضهر', 'رجل', 'كتف', 'باي', 'تراي', 'بطن']]] },
  ap: { t: 'Anterior / Posterior', s: 'الجزء الأمامي والخلفي من الجسم', d: [['Anterior أمامي', ['صدر', 'كتف', 'باي', 'رجل أمامي', 'بطن']], ['Posterior خلفي', ['ضهر', 'تراي', 'رجل خلفي', 'كتف']]] },
  bro: { t: 'كل عضلة في يوم', s: 'صدر، ضهر، رجل، كتف، دراع', d: [['صدر', ['صدر']], ['ضهر', ['ضهر']], ['رجل', ['رجل']], ['كتف', ['كتف']], ['دراع', ['باي', 'تراي']]] }
};
function curSplit() {
  if (!S.split || !SPLITS[S.split.id]) S.split = { id: 'ppl', idx: 0 };
  const sp = SPLITS[S.split.id]; S.split.idx = ((S.split.idx | 0) % sp.d.length + sp.d.length) % sp.d.length;
  return sp;
}
// ---------- exercise guides (images: free-exercise-db, public domain / Unlicense) ----------
const IMG = 'https://raw.githubusercontent.com/yuhonas/free-exercise-db/main/exercises/';
const GD = {
  'بنش برس': { i: 'Barbell_Bench_Press_-_Medium_Grip', y: 'barbell bench press form', m: 'صدر', s: ['اتمدد على البنش وخلي عينك تحت البار مباشرة، والقدمين ثابتين على الأرض.', 'امسك البار أعرض من الكتف شوية، وشد لوحي الكتف ورا وتحت (زي ما بتعصر حاجة بينهم).', 'فك البار ونزله بتحكم لحد منتصف الصدر، والكوع بزاوية حوالي 45 درجة عن الجسم مش مفتوح 90.', 'ادفع البار لفوق لحد ما دراعك يتفرد من غير ما تقفل الكوع بعنف.', 'نفس: شهيق وانت نازل، زفير وانت بتدفع.'], e: ['رفع الباسن من على البنش.', 'نزول البار على الرقبة أو البطن بدل منتصف الصدر.', 'تنطيط البار على الصدر.', 'وزن تقيل من غير حد يأمنك (سبوتر).'] },
  'بنش مائل دامبل': { i: 'Incline_Dumbbell_Press', y: 'incline dumbbell press form', m: 'صدر', s: ['اضبط البنش على ميل خفيف (30 إلى 45 درجة)، واقعد وضهرك ملزوق في البنش.', 'ادي الدامبلز لكتفك بكف إيدك قدام، وشد لوحي الكتف ورا.', 'ادفع الدامبلز لفوق وللداخل شوية لحد ما يتقابلوا فوق الصدر من غير ما يخبطوا.', 'نزلهم ببطء لحد ما الكوع ينزل لمستوى الصدر تقريبا وتحس بفرد في الصدر.'], e: ['ميل البنش أعلى من 45 درجة فيتحول التمرين للكتف.', 'نزول الدامبلز بسرعة.', 'فتح الكوع للجنب بزاوية 90.'] },
  'فلاي': { i: 'Dumbbell_Flyes', y: 'dumbbell fly form', m: 'صدر', s: ['اتمدد على البنش ومسك دامبل في كل إيد، الدراعين لفوق وكفوفك متقابلة.', 'اثني الكوع شوية وثبت الزاوية دي طول التمرين.', 'افتح دراعك للجنب في قوس واسع لحد ما تحس بشد في الصدر، من غير ما تنزل أقل من مستوى الكتف.', 'ارجع للأول بتخيل انك بتحضن شجرة، واعصر الصدر فوق.'], e: ['وزن تقيل يخليك تحوله بنش.', 'فرد الكوع بالكامل (ضغط على الكتف).', 'النزول لتحت الكتف بكتير.'] },
  'ضغط (Push-up)': { i: 'Pushups', y: 'push up proper form', m: 'صدر', s: ['حط إيدك على الأرض أعرض من الكتف شوية، والجسم خط مستقيم من الراس للكعب.', 'شد البطن والباسن عشان الجسم ميتقوسش.', 'نزل صدرك ببطء لحد ما يقرب من الأرض، والكوع بزاوية حوالي 45 درجة.', 'ادفع الأرض لفوق لحد ما تفرد دراعك.', 'لو صعب، اعملها والركبة على الأرض.'], e: ['نزول الباسن أو رفعه.', 'نزول نص نزلة بس.', 'فتح الكوع للجنب.', 'رفع الراس لقدام.'] },
  'ديبس': { i: 'Dips_-_Chest_Version', y: 'chest dips form', m: 'صدر', s: ['اطلع على جهاز الديبس وافرد دراعك، ومسك المقبضين.', 'ميّل جسمك لقدام شوية (للصدر) واثني الركبة وارفع الرجل لورا.', 'نزل ببطء لحد ما الكتف يوصل لمستوى الكوع تقريبا.', 'ادفع لفوق لحد ما تفرد دراعك من غير ما ترفع كتفك لودانك.', 'للتراي: خلي الجسم عمودي أكتر.'], e: ['النزول أعمق من اللي كتفك يستحمله.', 'تأرجح الجسم.', 'رفع الكتف ناحية الودن.'] },
  'سحب أمامي (لات)': { i: 'Wide-Grip_Lat_Pulldown', y: 'lat pulldown form', m: 'ضهر', s: ['اقعد وثبت فخدك تحت الوسادة، وامسك البار أعرض من الكتف.', 'ميّل ضهرك لورا شوية وافتح صدرك.', 'اسحب البار لحد أعلى الصدر، وفكر انك بتنزل كوعك للأرض مش بتشد بإيدك.', 'اعصر لوحي الكتف تحت، وبعدين ارجع بالبار لفوق بتحكم لحد ما دراعك يتفرد.'], e: ['سحب البار ورا الرقبة.', 'تأرجح الجسم لورا لتحريك الوزن.', 'الشد بالبايسبس بدل الضهر.', 'نص حركة بدون فرد كامل.'] },
  'تجديف بار': { i: 'Bent_Over_Barbell_Row', y: 'barbell bent over row form', m: 'ضهر', s: ['قف والرجلين بعرض الكتف، والبار قدام ساقك. انحني من الورك والركبة مثنية شوية.', 'ضهرك مفرود وزاويته تقريبا 45 درجة، ونظرك للأرض قدامك شوية.', 'اسحب البار ناحية أسفل الصدر والبطن، والكوع ورا الجسم.', 'اعصر الضهر فوق ثانية، ونزل البار بتحكم.'], e: ['تقوس الضهر.', 'استخدام الباسن والجسم كله للوزن.', 'سحب البار لحد الصدر العالي.', 'رفع الراس لفوق كتير.'] },
  'تجديف كابل': { i: 'Seated_Cable_Rows', y: 'seated cable row form', m: 'ضهر', s: ['اقعد وحط رجلك على المساند، والركبة مثنية شوية، وامسك المقبض.', 'ضهرك مفرود وصدرك لقدام.', 'اسحب المقبض ناحية بطنك وكوعك قريب من جسمك.', 'اعصر لوحي الكتف ثانية، وارجع بالمقبض ببطء من غير ما تحني ضهرك لقدام كتير.'], e: ['الميل لورا وقدام بجسمك مع كل عدة.', 'رفع الكتف لودانك.', 'سحب الوزن بالدراع بس.'] },
  'ديدلفت': { i: 'Barbell_Deadlift', y: 'conventional deadlift form', m: 'ضهر', s: ['قف والبار فوق منتصف قدمك، والرجلين بعرض الورك.', 'انزل وامسك البار بإيديك برا الركبة، وصدرك مرفوع وضهرك مفرود تماما.', 'خد نفس وشد البطن، وادفع الأرض برجلك (مش بتشد بضهرك).', 'البار يفضل ملزوق في رجلك وانت طالع، وفي الآخر افرد الورك واقف عدل.', 'نزله بنفس المسار بالتحكم: الورك لورا الأول وبعدين الركبة.'], e: ['تقوس الضهر. ده أخطر غلط في التمرين.', 'ابعاد البار عن الجسم.', 'رفع الباسن قبل الصدر.', 'الميل لورا في آخر الحركة (فرد زيادة).'] },
  'سحب ضيق': { i: 'Close-Grip_Front_Lat_Pulldown', y: 'close grip lat pulldown form', m: 'ضهر', s: ['اقعد وثبت فخدك، وامسك المقبض الضيق (V) بالكفين ناحية بعض.', 'ميّل لورا شوية وافتح صدرك.', 'اسحب لحد أعلى الصدر وكوعك جنب جسمك.', 'اعصر الضهر ثانية، وارجع لفوق بتحكم.'], e: ['السحب بالجسم كله.', 'نزول البار على البطن.', 'تقوس الضهر.'] },
  'سكوات': { i: 'Barbell_Squat', y: 'barbell back squat form', m: 'رجل', s: ['حط البار على عضلة الترابيس (مش الرقبة) وامسكه بإيديك، وارجع خطوتين لورا.', 'الرجلين أعرض من الكتف شوية، ومشاية القدم مفتوحة شوية لبره.', 'خد نفس، شد بطنك، وانزل بالورك لورا وتحت كأنك هتقعد على كرسي.', 'انزل لحد ما فخدك يبقى موازي للأرض أو أقل لو تقدر، والركبة ماشية في اتجاه صوابع القدم.', 'ادفع الأرض بكعبك ووسط القدم وقف.'], e: ['دخول الركبة لجوه.', 'رفع الكعب من الأرض.', 'تقوس أسفل الضهر في آخر النزلة.', 'نزول نص نزلة.', 'تحميل وزن كبير من غير تسخين.'] },
  'ليج برس': { i: 'Leg_Press', y: 'leg press form', m: 'رجل', s: ['اقعد وضهرك وراسك ملزوقين في الكرسي، ورجلك على المنصة بعرض الكتف.', 'فك الأمان وانزل المنصة ببطء لحد ما الركبة تعمل زاوية 90 درجة تقريبا.', 'ادفع بكعبك ووسط القدم لحد ما تفرد رجلك من غير ما تقفل الركبة بقوة.'], e: ['رفع الباسن من الكرسي في آخر النزلة.', 'قفل الركبة بعنف في الفرد.', 'دخول الركبة لجوه.', 'نزول قليل جدا.'] },
  'رومانيان ديدلفت': { i: 'Romanian_Deadlift', y: 'romanian deadlift form', m: 'رجل', s: ['امسك البار وقف عدل، والركبة مثنية شوية وثابتة.', 'ادفع الورك لورا كأنك بتقفل باب بمؤخرتك، والبار قريب من فخدك وساقك.', 'نزل لحد ما تحس بشد قوي في ضهر الفخد (غالبا تحت الركبة بشوية)، وضهرك مفرود.', 'ادفع الورك لقدام وارجع لوضع الوقوف واعصر الأرداف.'], e: ['تقوس الضهر.', 'ثني الركبة كتير (يتحول لسكوات).', 'ابعاد البار عن الجسم.', 'النزول أكتر من اللي ضهرك يسمح بيه.'] },
  'ليج كيرل': { i: 'Lying_Leg_Curls', y: 'lying leg curl form', m: 'رجل', s: ['اتمدد على الجهاز على بطنك، والوسادة فوق الكعب مباشرة.', 'مسك المقابض وثبت الباسن على الكرسي.', 'اثني رجلك لحد ما الوسادة تقرب من الباسن، واعصر ضهر الفخد.', 'نزل ببطء (3 ثواني تقريبا) من غير ما الوزن يرمي.'], e: ['رفع الباسن من الكرسي.', 'استخدام العزم بدل العضل.', 'نزول سريع للوزن.'] },
  'سمانة': { i: 'Standing_Calf_Raises', y: 'standing calf raise form', m: 'رجل', s: ['قف على حافة الجهاز أو درجة، ووسط القدم على الحافة والكعب برا.', 'انزل الكعب لتحت لحد ما تحس بشد في السمانة.', 'اطلع على مشط القدم لأعلى ما تقدر وعد ثانية.', 'نزل ببطء. اعمل عدات كتير (12 إلى 20) لأن السمانة بتتحمل.'], e: ['حركة قصيرة من غير شد ولا تحت.', 'تنطيط بسرعة.', 'ثني الركبة.'] },
  'ضغط كتف دامبل': { i: 'Dumbbell_Shoulder_Press', y: 'dumbbell shoulder press form', m: 'كتف', s: ['اقعد وضهرك ملزوق في الكرسي، والدامبلز عند مستوى الكتف وكفوفك للأمام.', 'شد البطن، وادفع الدامبلز لفوق لحد ما يتقابلوا فوق راسك تقريبا.', 'نزلهم بتحكم لحد ما الكوع ينزل لمستوى الكتف أو أقل شوية.'], e: ['تقويس أسفل الضهر وكأنك بتعمل بنش.', 'رفع الكتف لودانك.', 'نزول الدامبلز بسرعة.'] },
  'رفرفة جانبي': { i: 'Side_Lateral_Raise', y: 'dumbbell lateral raise form', m: 'كتف', s: ['قف ودامبل خفيف في كل إيد جنب فخدك، وكوعك مثني شوية.', 'ارفع الدراع للجنب لحد مستوى الكتف، وقود الحركة بالكوع مش بالكف.', 'ثبت ثانية فوق، ونزل ببطء.', 'استخدم وزن خفيف، الكتف الجانبي عضلة صغيرة.'], e: ['استخدام وزن تقيل وتأرجح الجسم.', 'رفع الدراع فوق مستوى الكتف.', 'رفع الكتف لودانك.'] },
  'رفرفة خلفي': { i: 'Reverse_Flyes', y: 'rear delt fly form', m: 'كتف', s: ['انحني من الورك والضهر مفرود (أو اتسند بصدرك على بنش مائل)، والدامبلز تحت صدرك.', 'كوعك مثني شوية.', 'افتح دراعك للجنب لحد مستوى الكتف، واعصر لوحي الكتف.', 'نزل ببطء. استخدم وزن خفيف.'], e: ['تأرجح الجسم.', 'وزن تقيل يخلي الضهر هو اللي يشتغل.', 'تقوس الضهر.'] },
  'ضغط كتف بار': { i: 'Barbell_Shoulder_Press', y: 'barbell overhead press form', m: 'كتف', s: ['امسك البار أعرض من الكتف شوية، وابدأ من مستوى الترقوة.', 'شد البطن والأرداف، وادفع البار لفوق وراسك تتحرك لورا شوية ثم ترجع تحت البار.', 'افرد دراعك فوق راسك مباشرة، ونزل البار بتحكم لمستوى الترقوة.'], e: ['تقويس أسفل الضهر.', 'ضغط البار قدام الوش بعيد.', 'استخدام الرجل في الدفع (إلا لو ده تمرين Push Press).'] },
  'باي بار': { i: 'Barbell_Curl', y: 'barbell curl form', m: 'باي', s: ['قف ومسك البار بكفوفك لفوق بعرض الكتف، والكوع جنب جسمك.', 'ارفع البار بثني الكوع لحد ما تحس بانقباض في البايسبس.', 'ثبت ثانية فوق، ونزل ببطء لحد فرد الدراع كامل.'], e: ['تأرجح الضهر لرفع الوزن.', 'تحريك الكوع لقدام.', 'نزول سريع للبار.', 'وزن تقيل جدا.'] },
  'باي دامبل': { i: 'Dumbbell_Bicep_Curl', y: 'dumbbell bicep curl form', m: 'باي', s: ['قف ودامبل في كل إيد، الكوع ملزوق في جنبك والكفوف لقدام.', 'ارفع دامبل واحد أو الاتنين بالتبادل، ولف الكف لفوق وانت طالع.', 'اعصر البايسبس فوق، ونزل ببطء.'], e: ['تأرجح الجسم.', 'رفع الكتف.', 'حركة غير كاملة تحت.'] },
  'هامر': { i: 'Hammer_Curls', y: 'hammer curl form', m: 'باي', s: ['قف ودامبل في كل إيد، الكفوف متقابلة (زي ما بتمسك شاكوش).', 'ارفع الدامبل لحد الكتف والكوع ثابت جنبك.', 'نزل ببطء. التمرين ده بيشتغل عضلة الدراع الأمامي كمان.'], e: ['تأرجح الجسم.', 'تحريك الكوع.', 'وزن زيادة.'] },
  'باي كابل': { i: 'Standing_Biceps_Cable_Curl', y: 'cable bicep curl form', m: 'باي', s: ['قف قدام الكابل المنخفض ومسك البار أو المقبض بكفوف لفوق.', 'الكوع ثابت جنبك، واثني الدراع لحد ما تقرب من الكتف.', 'اعصر فوق، ونزل ببطء والكابل بيفضل مشدود عليك طول الوقت.'], e: ['تأرجح الضهر.', 'تحريك الكوع لقدام.', 'ترك الكابل يرتاح تحت (فقدان الشد).'] },
  'تراي كابل': { i: 'Triceps_Pushdown', y: 'triceps pushdown form', m: 'تراي', s: ['قف قدام الكابل العالي، ومسك البار أو الحبل، والكوع ملزوق في جنبك.', 'انزل بالدراع لتحت لحد ما تفرده بالكامل واعصر التراي.', 'ارجع لحد ما الكوع يعمل زاوية 90 درجة، وجسمك ثابت.'], e: ['تحريك الكوع للأمام والخلف.', 'الميل بالجسم لقدام لدفع الوزن.', 'وزن تقيل يخليك تعمل حركة ناقصة.'] },
  'ضغط فرنسي': { i: 'EZ-Bar_Skullcrusher', y: 'skull crusher form', m: 'تراي', s: ['اتمدد على بنش ومسك البار EZ، ودراعك لفوق فوق الصدر.', 'اثني الكوع ببطء وانزل البار ناحية الجبهة (أو ورا الراس شوية).', 'الكوع يفضل ثابت ومش بيتفتح للجنب.', 'ادفع لفوق لحد ما تفرد الدراع واعصر التراي.'], e: ['فتح الكوع للجنب.', 'نزول البار بسرعة على الوش.', 'وزن زيادة من غير سبوتر.'] },
  'تراي دامبل خلف الراس': { i: 'Standing_Dumbbell_Triceps_Extension', y: 'overhead dumbbell triceps extension form', m: 'تراي', s: ['قف أو اقعد وامسك دامبل بالإيدين فوق راسك.', 'اثني الكوع لحد ما الدامبل ينزل ورا الراس، والكوع قريب من وشك.', 'افرد دراعك لفوق واعصر التراي.'], e: ['فتح الكوع لبره.', 'تقوس الضهر.', 'وزن تقيل على الكتف.'] },
  'كرانش': { i: 'Crunches', y: 'crunch form', m: 'بطن', s: ['اتمدد على ضهرك والركبة مثنية والرجل على الأرض، وإيدك جنب راسك أو على الصدر.', 'ارفع كتفك وضهرك العلوي من الأرض ببطء وشد البطن.', 'ثبت ثانية فوق، ونزل ببطء.'], e: ['شد الرقبة بالإيد.', 'رفع الضهر كله من الأرض (ده سيت أب).', 'تنطيط بسرعة.'] },
  'رفع رجل': { i: 'Flat_Bench_Lying_Leg_Raise', y: 'lying leg raise form', m: 'بطن', s: ['اتمدد على ضهرك على بنش أو الأرض، ومسك البنش أو حط إيدك تحت الباسن.', 'ارفع رجليك المفرودتين (أو مثنيتين شوية) لحد ما تبقى عمودية على الأرض.', 'نزل ببطء من غير ما الرجل تلمس الأرض.'], e: ['تقويس أسفل الضهر.', 'تأرجح الرجل بالعزم.', 'نزول سريع.'] },
  'بلانك': { i: 'Plank', y: 'plank form', m: 'بطن', s: ['استند على الساعدين والكوع تحت الكتف، وعلى مشط القدم.', 'خلي الجسم خط مستقيم من الراس للكعب، وشد البطن والأرداف.', 'اثبت 20 إلى 60 ثانية وكمل تنفس عادي.'], e: ['نزول الباسن أو رفعه.', 'حبس النفس.', 'رفع الراس لقدام.'] },
  'كرانش كابل': { i: 'Cable_Crunch', y: 'cable crunch form', m: 'بطن', s: ['اركع قدام الكابل العالي ومسك الحبل جنب راسك.', 'لف جسمك لتحت بتقوس العمود الفقري وقرب الكوع من الركبة.', 'اعصر البطن، وارجع لفوق ببطء. الحركة من البطن مش من الورك.'], e: ['السحب بالإيد بدل البطن.', 'الجلوس على الكعب (حركة ورك).', 'وزن تقيل يخليك تفقد الحركة.'] },
  'ليج إكستنشن': { i: 'Leg_Extensions', y: 'leg extension form', m: 'رجل', s: ['اقعد على الجهاز وضهرك ملزوق، والوسادة فوق مشط القدم.', 'افرد رجلك لحد ما تتفرد تماما واعصر الفخد الأمامي ثانية.', 'نزل ببطء لحد زاوية 90 درجة تقريبا.'], e: ['تنطيط الوزن.', 'رفع الباسن من الكرسي.', 'وزن زيادة يضغط على الركبة.'] },
  'لانجز': { i: 'Dumbbell_Lunges', y: 'dumbbell lunge form', m: 'رجل', s: ['قف ودامبل في كل إيد جنبك.', 'خد خطوة كبيرة لقدام وانزل بالركبة الخلفية ناحية الأرض.', 'الركبة الأمامية فوق الكعب مش قدامه، وضهرك مفرود.', 'ادفع بالرجل الأمامية وارجع، وبدل الرجل.'], e: ['خطوة قصيرة.', 'الركبة الأمامية تعدي صوابع القدم.', 'الميل بالجسم لقدام.', 'دخول الركبة لجوه.'] },
  'هيب ثرست': { i: 'Barbell_Hip_Thrust', y: 'barbell hip thrust form', m: 'رجل', s: ['اقعد على الأرض وضهرك العلوي مسنود على بنش، والبار فوق الورك (حط وسادة).', 'القدمين على الأرض بعرض الورك، والركبة مثنية.', 'ادفع بكعبك وارفع الورك لحد ما الجسم من الكتف للركبة يبقى خط مستقيم.', 'اعصر الأرداف ثانية، ونزل ببطء.'], e: ['تقوس أسفل الضهر.', 'رفع الورك أكتر من اللازم.', 'وضع القدم بعيد جدا أو قريب جدا.'] }
};
const GALIAS = { 'سحب أمامي (لات)': 'سحب أمامي (لات)' };
function guideHTML(name) {
  const g = GD[name]; if (!g) return '';
  const yt = 'https://www.youtube.com/results?search_query=' + encodeURIComponent(g.y);
  const yta = 'https://www.youtube.com/results?search_query=' + encodeURIComponent(name + ' شرح التمرين');
  return `<div class="guide"><div class="gh"><b>${esc(name)}</b><button type="button" class="gx" data-gx>✕</button></div>
    <div class="gimgs"><img loading="lazy" alt="${esc(name)} - البداية" src="${IMG}${g.i}/0.jpg"><img loading="lazy" alt="${esc(name)} - النهاية" src="${IMG}${g.i}/1.jpg"></div>
    <div class="mut" style="font-size:12px">الصورة الأولى بداية الحركة والتانية نهايتها.</div>
    <h3>إزاي تعمله صح</h3><ol>${g.s.map(x => `<li>${esc(x)}</li>`).join('')}</ol>
    <h3>أخطاء شائعة</h3><ul>${g.e.map(x => `<li>${esc(x)}</li>`).join('')}</ul>
    <div class="gl"><a class="btn sec" href="${yt}" target="_blank" rel="noopener">▶ فيديو (English)</a><a class="btn sec" href="${yta}" target="_blank" rel="noopener">▶ فيديو (عربي)</a></div>
    <div class="mut" style="font-size:11px;margin-top:6px">الصور: free-exercise-db (ملكية عامة)</div></div>`;
}

let selG = 'صدر', selType = 'غداء', selEx = '';

// ---------- today ----------
let tab = 'home', day = today(), editId = null;
function ring(frac, over) {
  const R = 70, C = 2 * Math.PI * R, f = Math.max(0, Math.min(1, frac));
  return `<svg viewBox="0 0 170 170"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2dd4a7"/><stop offset="1" stop-color="#38bdf8"/></linearGradient></defs>
  <circle cx="85" cy="85" r="${R}" fill="none" stroke="#0a1124" stroke-width="14"/>
  <circle cx="85" cy="85" r="${R}" fill="none" stroke="${over ? '#f87171' : 'url(#g)'}" stroke-width="14" stroke-linecap="round" stroke-dasharray="${(C * f).toFixed(1)} ${C.toFixed(1)}"/></svg>`;
}
function viewToday(part) {
  const T = targets();
  const meals = S.meals.filter(m => m.date === day);
  const kcal = meals.reduce((a, m) => a + m.kcal, 0), prot = meals.reduce((a, m) => a + (m.p || 0), 0), carb = meals.reduce((a, m) => a + (m.c || 0), 0), fat = meals.reduce((a, m) => a + (m.f || 0), 0);
  const em = editId ? S.meals.find(m => m.id === editId) : null;
  const wk = S.workouts.filter(w => w.date === day);
  const names = [...new Set(S.workouts.map(w => w.exercise))];
  const left = Math.round(T.kcal - kcal);
  const sp = curSplit(), sd = sp.d[S.split.idx], grps = sd[1];
  if (!grps.includes(selG)) selG = grps[0];
  const out = `
  <div class="card"><div class="row" style="margin:0"><button class="btn sec" id="prev" style="width:56px;flex:none;margin:0">›</button>
    <input type="date" id="day" value="${day}"><button class="btn sec" id="next" style="width:56px;flex:none;margin:0">‹</button></div></div>

  <div class="card hero"><h2>${svg('bolt')} ملخص اليوم</h2>
    <div class="ring">${ring(kcal / T.kcal, kcal > T.kcal)}<div class="c"><b>${ar(Math.round(kcal))}</b><span>من ${ar(T.kcal)} سعر</span><span>${left >= 0 ? 'باقي ' + ar(left) : 'زيادة ' + ar(-left)}</span></div></div>
    <div class="mx">${[['بروتين', prot, T.protein, 'pr'], ['كارب', carb, T.carbs, 'cb'], ['دهون', fat, T.fat, 'ft']].map(([n, v, t, c]) => `<div><div class="mut">${n}</div><b>${ar(r1(v))}</b> <span class="mut">/ ${ar(t)} جم</span><div class="bar ${c}"><i style="width:${t ? Math.min(100, v / t * 100) : 0}%"></i></div></div>`).join('')}</div>
    </div>

  <div class="card"><h2>${svg('food')} ${em ? 'تعديل وجبة' : 'أضف وجبة'}</h2>
    <div class="chips">${MEALT.map(t => `<button data-mt="${t}" class="${t === (em && em.type || selType) ? 'on' : ''}">${t}</button>`).join('')}</div>
    <div class="mut" style="margin-bottom:6px">اختار أكلة سريعة (قيم تقريبية) أو اكتب بنفسك:</div>
    <div class="chips">${FOODS.map((f, i) => `<button data-food="${i}">${f[0]}</button>`).join('')}</div>
    <div class="row"><button class="btn sec bi" id="scanBtn" type="button">${svg('photos')} صوّر الوجبة</button><button class="btn sec bi" id="chatBtn2" type="button">${svg('chat')} اسأل المساعد</button></div>
    <input type="file" id="scanFile" accept="image/*" hidden>
    <div id="scanNote"></div>
    <form id="mealForm"><div class="row"><input name="name" placeholder="اسم الوجبة" required value="${em ? esc(em.name) : ''}"></div>
      <div class="row"><input name="kcal" inputmode="decimal" placeholder="سعرات" required value="${em ? em.kcal : ''}"><input name="p" inputmode="decimal" placeholder="بروتين جم" value="${em && em.p ? em.p : ''}"></div>
      <div class="row"><input name="c" inputmode="decimal" placeholder="كارب جم" value="${em && em.c ? em.c : ''}"><input name="f" inputmode="decimal" placeholder="دهون جم" value="${em && em.f ? em.f : ''}"></div>
      <button class="btn">${em ? 'احفظ التعديل' : 'أضف الوجبة'}</button>${em ? '<button class="btn sec" type="button" id="cancelEdit">إلغاء</button>' : ''}</form>
    ${meals.map(m => `<div class="item"><span>${m.type ? '<span class="mut">' + esc(m.type) + ' · </span>' : ''}${esc(m.name)}<br><span class="mut">${ar(Math.round(m.kcal))} سعر · ب ${ar(r1(m.p || 0))} · ك ${ar(r1(m.c || 0))} · د ${ar(r1(m.f || 0))} جم</span></span><span style="display:flex;gap:6px"><button class="btn del" style="color:var(--ac2);border-color:#38bdf844" data-editmeal="${m.id}">تعديل</button><button class="btn del" data-delmeal="${m.id}">حذف</button></span></div>`).join('')}
  </div>
<!--SPLIT-->
  <div class="card"><h2>${svg('dumb')} تمرين النهاردة</h2>
    <label class="f">نظام التمرين</label>
    <select id="splitSel">${Object.entries(SPLITS).map(([k, v]) => `<option value="${k}" ${k === S.split.id ? 'selected' : ''}>${v.t}</option>`).join('')}</select>
    <div class="mut" style="margin:4px 0 8px">${sp.s}${sp.d.length > 1 ? ' · ' + ar(sp.d.length) + ' أيام بالدور' : ''}</div>
    ${sp.d.length > 1 ? `<div class="chips">${sp.d.map((d, i) => `<button data-sd="${i}" class="${i === S.split.idx ? 'on' : ''}">${d[0]}</button>`).join('')}</div>` : ''}
    ${grps.length > 1 ? `<div class="chips">${grps.map(g => `<button data-g="${g}" class="${g === selG ? 'on' : ''}">${g}</button>`).join('')}</div>` : ''}
    <div class="chips">${EXG[selG].map(n => `<button data-ex="${esc(n)}" class="${n === selEx ? 'on' : ''}">${n}</button>`).join('')}</div>
    <div id="guideBox">${guideHTML(selEx)}</div>
    <form id="exForm"><div class="row"><input name="exercise" list="exnames" placeholder="اسم التمرين" required></div>
      <datalist id="exnames">${names.map(n => `<option value="${esc(n)}">`).join('')}</datalist>
      <div class="row"><input name="kg" inputmode="decimal" placeholder="الوزن كجم" required><input name="reps" inputmode="numeric" placeholder="العدات" required></div>
      <button class="btn">أضف سيت</button></form>
    ${sp.d.length > 1 ? '<button class="btn sec" type="button" id="sdNext">خلصت اليوم ← التمرينة اللي بعدها: ' + esc(sp.d[(S.split.idx + 1) % sp.d.length][0]) + '</button>' : ''}
    ${wk.map(w => {
      const prev = lastBefore(w.exercise, day);
      return `<div class="ex"><b>${esc(w.exercise)}</b>${GD[w.exercise] ? `<button type="button" class="exg" data-guide="${esc(w.exercise)}">شرح</button>` : ''}${w.sets.map((s, i) => `<span class="chip">${s.kg}×${s.reps}<a href="#" data-delset="${w.id}:${i}">✕</a></span>`).join('')}
        <div class="mut">${prev ? 'آخر مرة (' + fmtDate(prev.date) + '): ' + prev.sets.map(s => s.kg + '×' + s.reps).join(' ، ') : 'أول مرة'}</div></div>`;
    }).join('') || '<div class="mut" style="margin-top:8px">لسه ما سجلتش تمرين.</div>'}
  </div>`;
  const k = out.indexOf('<!--SPLIT-->'), dateCard = out.slice(0, out.indexOf('</div></div>') + 12);
  return part === 'work' ? dateCard + out.slice(k + 12) : out.slice(0, k);
}
function viewHome() {
  const T = targets(), kcal = S.meals.filter(m => m.date === today()).reduce((a, m) => a + m.kcal, 0);
  const sp = curSplit(), sd = sp.d[S.split.idx], sets = S.workouts.filter(w => w.date === today()).reduce((a, w) => a + w.sets.length, 0);
  return `<h1 style="margin:6px 0 12px">تعمل إيه النهاردة؟</h1>
  <a href="#" class="card hero go" data-go="food"><h2>${svg('food')} الأكل</h2><div class="mut">سجل وجباتك وشوف سعراتك والبروتين</div><div class="big" style="font-size:26px">${ar(Math.round(kcal))} <span class="mut" style="font-size:14px">/ ${ar(T.kcal)} سعر</span></div></a>
  <a href="#" class="card hero go" data-go="work"><h2>${svg('dumb')} التمرين</h2><div class="mut">${sp.t} · الجاي: ${esc(sd[0])}</div><div class="big" style="font-size:26px">${ar(sets)} <span class="mut" style="font-size:14px">سيت النهاردة</span></div></a>
  <div class="row"><button class="btn sec" data-go="weight">الوزن</button><button class="btn sec" data-go="photos">الصور</button><button class="btn sec" data-go="progress">التقدم</button></div>`;
}
function lastBefore(ex, d) { return S.workouts.filter(w => w.exercise === ex && w.date < d).sort((a, b) => b.date.localeCompare(a.date))[0]; }
function bindToday() {
  const $ = s => document.querySelector(s) || {};
  $('#day').onchange = e => { day = e.target.value || today(); render(); };
  $('#prev').onclick = () => { day = addDays(day, -1); render(); };
  $('#next').onclick = () => { day = addDays(day, 1); render(); };
  document.querySelectorAll('[data-mt]').forEach(b => b.onclick = () => { selType = b.dataset.mt; document.querySelectorAll('[data-mt]').forEach(x => x.classList.toggle('on', x === b)); });
  document.querySelectorAll('[data-food]').forEach(b => b.onclick = () => { const f = FOODS[b.dataset.food], fm = $('#mealForm'); fm.name.value = f[0]; fm.kcal.value = f[1]; fm.p.value = f[2]; fm.c.value = f[3]; fm.f.value = f[4]; });
  document.querySelectorAll('[data-g]').forEach(b => b.onclick = () => { selG = b.dataset.g; render(); });
  $('#splitSel').onchange = e => { S.split = { id: e.target.value, idx: 0 }; save(); render(); toast('اتغير النظام'); };
  document.querySelectorAll('[data-sd]').forEach(b => b.onclick = () => { S.split.idx = +b.dataset.sd; save(); render(); });
  if ($('#sdNext')) $('#sdNext').onclick = () => { S.split.idx++; curSplit(); save(); render(); };
  const showGuide = n => { selEx = n; const gb = document.querySelector('#guideBox'); if (gb) { gb.innerHTML = guideHTML(n); const x = gb.querySelector('[data-gx]'); if (x) x.onclick = () => showGuide(''); if (n && gb.firstChild) gb.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } document.querySelectorAll('[data-ex]').forEach(c => c.classList.toggle('on', c.dataset.ex === n)); };
  document.querySelectorAll('[data-ex]').forEach(b => b.onclick = () => { $('#exForm').exercise.value = b.dataset.ex; showGuide(b.dataset.ex); });
  document.querySelectorAll('[data-guide]').forEach(b => b.onclick = () => showGuide(b.dataset.guide));
  if ($('#exForm').exercise) $('#exForm').exercise.addEventListener('change', e => { if (GD[e.target.value.trim()]) showGuide(e.target.value.trim()); });
  { const x = document.querySelector('#guideBox [data-gx]'); if (x) x.onclick = () => showGuide(''); }
  $('#mealForm').onsubmit = e => {
    e.preventDefault(); const f = e.target, k = num(f.kcal.value), p = num(f.p.value) || 0, c = num(f.c.value) || 0, fa = num(f.f.value) || 0;
    if (!isFinite(k) || k < 0) return toast('اكتب السعرات بالأرقام');
    if (editId) { const m = S.meals.find(x => x.id === editId); if (m) Object.assign(m, { name: f.name.value.trim(), kcal: k, p, c, f: fa }); editId = null; }
    else S.meals.push({ id: uid(), date: day, type: selType, name: f.name.value.trim(), kcal: k, p, c, f: fa });
    save(); render();
  };
  document.querySelectorAll('[data-editmeal]').forEach(b => b.onclick = () => { editId = b.dataset.editmeal; render(); window.scrollTo(0, 420); });
  if ($('#cancelEdit')) $('#cancelEdit').onclick = () => { editId = null; render(); };
  $('#scanBtn').onclick = () => $('#scanFile').click();
  $('#scanFile').onchange = e => { if (e.target.files[0]) scanMeal(e.target.files[0]); e.target.value = ''; };
  $('#chatBtn2').onclick = openChat;
  document.querySelectorAll('[data-delmeal]').forEach(b => b.onclick = () => { S.meals = S.meals.filter(m => m.id !== b.dataset.delmeal); save(); render(); });
  $('#exForm').onsubmit = e => {
    e.preventDefault(); const f = e.target, kg = num(f.kg.value), reps = parseInt(f.reps.value, 10);
    if (!isFinite(kg) || !(reps > 0)) return toast('اكتب الوزن والعدات بالأرقام');
    const name = f.exercise.value.trim();
    let w = S.workouts.find(x => x.date === day && x.exercise === name);
    if (!w) { w = { id: uid(), date: day, exercise: name, sets: [] }; S.workouts.push(w); }
    w.sets.push({ kg, reps }); save(); render();
    const nf = $('#exForm'); nf.exercise.value = name; nf.kg.value = kg; nf.reps.value = reps;
  };
  document.querySelectorAll('[data-delset]').forEach(a => a.onclick = ev => {
    ev.preventDefault(); const [id, i] = a.dataset.delset.split(':'), w = S.workouts.find(x => x.id === id); w.sets.splice(+i, 1);
    if (!w.sets.length) S.workouts = S.workouts.filter(x => x.id !== id); save(); render();
  });
}

// ---------- weight ----------
function chart(points) {
  if (points.length < 2) return '<div class="mut">محتاج قراءتين على الأقل عشان يظهر الرسم.</div>';
  const W = 320, H = 150, P = 24;
  const xs = points.map(p => parse(p.date).getTime()), ys = points.map(p => p.kg);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys) - 0.5, y1 = Math.max(...ys) + 0.5;
  const X = x => P + (x1 === x0 ? 0 : (x - x0) / (x1 - x0)) * (W - 2 * P);
  const Y = y => H - P - (y - y0) / (y1 - y0) * (H - 2 * P);
  const pts = points.map(p => [X(parse(p.date).getTime()), Y(p.kg)]);
  const d = pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' ');
  const area = d + ` L${pts[pts.length - 1][0].toFixed(1)} ${H - P} L${pts[0][0].toFixed(1)} ${H - P} Z`;
  return `<svg class="chart" viewBox="0 0 ${W} ${H}"><defs><linearGradient id="a" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2dd4a7" stop-opacity=".35"/><stop offset="1" stop-color="#2dd4a7" stop-opacity="0"/></linearGradient></defs>
    <path d="${area}" fill="url(#a)"/><path d="${d}" fill="none" stroke="#2dd4a7" stroke-width="2.5" stroke-linejoin="round"/>
    ${pts.map(p => `<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="3.5" fill="#0b1020" stroke="#2dd4a7" stroke-width="2"/>`).join('')}
    <text x="4" y="${P}" fill="#9aa6cc" font-size="11">${r1(y1)}</text><text x="4" y="${H - P}" fill="#9aa6cc" font-size="11">${r1(y0)}</text></svg>`;
}
function viewWeight() {
  const ws = [...S.weights].sort((a, b) => a.date.localeCompare(b.date)), last = ws[ws.length - 1], first = ws[0];
  const diff = last && first && last !== first ? r1(last.kg - first.kg) : null;
  return `<div class="card hero"><div class="mut">وزنك الحالي</div><div class="big">${last ? ar(last.kg) : '–'} <span style="font-size:16px">كجم</span></div>
    ${diff != null ? `<div class="mut">التغير من أول قراءة: <b style="color:#fff">${diff > 0 ? '+' : ''}${ar(diff)} كجم</b></div>` : ''}</div>
  <div class="card"><h2>${svg('weight')} سجل وزنك</h2>
    <form id="wForm"><div class="row"><input type="date" name="date" value="${today()}"><input name="kg" inputmode="decimal" placeholder="كجم" required></div>
    <button class="btn">سجل الوزن</button></form>
    <div class="note">وزنك الجديد بيعدّل السعرات والبروتين تلقائيا.</div></div>
  <div class="card"><h2>الرسم</h2>${chart(ws.slice(-30))}</div>
  <div class="card"><h2>القراءات</h2>${[...ws].reverse().map(w => `<div class="item"><span>${ar(w.kg)} كجم <span class="mut">${fmtDate(w.date)}</span></span><button class="btn del" data-delw="${w.id}">حذف</button></div>`).join('') || '<div class="mut">مفيش قراءات.</div>'}</div>`;
}
function bindWeight() {
  $('#wForm').onsubmit = e => {
    e.preventDefault(); const kg = num(e.target.kg.value), d = e.target.date.value || today();
    if (!(kg > 20 && kg < 400)) return toast('وزن غلط');
    S.weights = S.weights.filter(w => w.date !== d); S.weights.push({ id: uid(), date: d, kg }); save(); render();
  };
  document.querySelectorAll('[data-delw]').forEach(b => b.onclick = () => { S.weights = S.weights.filter(w => w.id !== b.dataset.delw); save(); render(); });
}

// ---------- photos ----------
let photoCache = [], picked = [];
const urls = new Map();
function urlOf(p) { if (!urls.has(p.id)) urls.set(p.id, URL.createObjectURL(p.blob)); return urls.get(p.id); }
async function viewPhotos() {
  photoCache = (await photoAll()).sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
  picked = picked.filter(id => photoCache.some(p => p.id === id));
  const cmp = picked.length === 2 ? picked.map(id => photoCache.find(p => p.id === id)).sort((a, b) => a.date.localeCompare(b.date)) : null;
  return `<div class="card"><h2>${svg('photos')} صور التقدم</h2>
    <div class="note" style="margin-top:0">${svg('shield').replace('<svg', '<svg style="width:16px;height:16px;vertical-align:-3px;stroke:#38bdf8;fill:none;stroke-width:2"')} الصور بتتحفظ على موبايلك بس ومش بتترفع على أي سيرفر.</div>
    <label class="f">تاريخ الصورة</label><input type="date" id="pdate" value="${today()}">
    <label class="f">اختار صور</label><input type="file" id="pfile" accept="image/*" multiple></div>
    ${cmp ? `<div class="card"><h2>مقارنة</h2><div class="cmp">${cmp.map(p => `<div><img src="${urlOf(p)}"><div class="mut" style="text-align:center">${fmtDate(p.date)}</div></div>`).join('')}</div></div>` : ''}
    <div class="card"><h2>المعرض (${ar(photoCache.length)})</h2>
    <div class="mut">اضغط على صورتين عشان تقارنهم.</div>
    <div class="grid" style="margin-top:10px">${photoCache.map(p => `<div><img data-pick="${p.id}" class="${picked.includes(p.id) ? 'sel' : ''}" src="${urlOf(p)}"><div class="mut" style="text-align:center">${fmtDate(p.date)}</div><button class="btn del" style="width:100%;margin-top:4px" data-delp="${p.id}">حذف</button></div>`).join('')}</div></div>`;
}
function shrink(file) {
  return new Promise((res, rej) => {
    const img = new Image(), u = URL.createObjectURL(file);
    img.onload = () => {
      const k = Math.min(1, 1280 / Math.max(img.width, img.height)), c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(u);
      c.toBlob(b => b ? res(b) : rej(new Error('blob')), 'image/jpeg', 0.82);
    };
    img.onerror = () => { URL.revokeObjectURL(u); rej(new Error('img')); };
    img.src = u;
  });
}
function bindPhotos() {
  $('#pfile').onchange = async e => {
    const d = $('#pdate').value || today();
    try { for (const f of e.target.files) await photoPut({ id: uid(), date: d, blob: await shrink(f) }); toast('اتحفظت'); render(); }
    catch (err) { toast('الصورة ما اتحفظتش'); }
  };
  document.querySelectorAll('[data-pick]').forEach(i => i.onclick = () => { const id = i.dataset.pick; picked = picked.includes(id) ? picked.filter(x => x !== id) : [...picked, id].slice(-2); render(); });
  document.querySelectorAll('[data-delp]').forEach(b => b.onclick = async () => { if (!confirm('تمسح الصورة؟')) return; await photoDel(b.dataset.delp); urls.delete(b.dataset.delp); render(); });
}

// ---------- progress ----------
function weekStats(startStr) {
  const end = addDays(startStr, 6), inW = d => d >= startStr && d <= end;
  const meals = S.meals.filter(m => inW(m.date)), days = new Set(meals.map(m => m.date));
  const kcal = meals.reduce((a, m) => a + m.kcal, 0), p = meals.reduce((a, m) => a + (m.p || 0), 0);
  const ws = S.weights.filter(w => inW(w.date)), wk = S.workouts.filter(w => inW(w.date));
  return { start: startStr, kcal: days.size ? kcal / days.size : null, p: days.size ? p / days.size : null, kg: ws.length ? ws.reduce((a, w) => a + w.kg, 0) / ws.length : null,
    sessions: new Set(wk.map(w => w.date)).size, vol: wk.reduce((a, w) => a + w.sets.reduce((b, s) => b + s.kg * s.reps, 0), 0) };
}
function viewProgress() {
  const t = today(), dow = parse(t).getDay(), mon = addDays(t, -((dow + 1) % 7)), T = targets();
  const weeks = [3, 2, 1, 0].map(i => weekStats(addDays(mon, -7 * i)));
  const f = (v, d = 0) => v == null ? '–' : ar(d ? r1(v) : Math.round(v));
  const first = weeks.find(w => w.kg != null), lastw = [...weeks].reverse().find(w => w.kg != null);
  const diff = first && lastw && first !== lastw ? r1(lastw.kg - first.kg) : null;
  const cur = weeks[3];
  return `<div class="card hero"><h2>${svg('progress')} الأسبوع ده</h2><div class="macros">
    <div class="mac"><b>${ar(cur.sessions)}</b><span class="mut">تمارين</span></div>
    <div class="mac"><b>${f(cur.kcal)}</b><span class="mut">متوسط سعرات</span></div>
    <div class="mac"><b>${f(cur.p)}</b><span class="mut">متوسط بروتين</span></div></div></div>
  <div class="card"><h2>آخر 4 أسابيع</h2>
    <div class="mut" style="margin-bottom:8px">الأسبوع بيبدأ السبت. المتوسط على الأيام اللي سجلت فيها أكل.</div>
    <table><tr><th>الأسبوع</th><th>وزن</th><th>سعرات</th><th>بروتين</th><th>تمارين</th><th>حجم</th></tr>
    ${weeks.map(w => `<tr><td>${fmtDate(w.start)}</td><td>${f(w.kg, 1)}</td><td>${f(w.kcal)}</td><td>${f(w.p)}</td><td>${ar(w.sessions)}</td><td>${ar(Math.round(w.vol))}</td></tr>`).join('')}</table>
    <div class="mut" style="margin-top:10px">حجم = مجموع (وزن × عدات). ${diff != null ? 'تغير الوزن: <b style="color:#fff">' + (diff > 0 ? '+' : '') + ar(diff) + ' كجم</b>.' : ''}</div></div>
  <div class="card"><h2>هدفك</h2><div class="mut">${ar(T.kcal)} سعر و ${ar(T.protein)} جم بروتين في اليوم.</div></div>`;
}

// ---------- me (profile + backup) ----------
const b64 = blob => new Promise(r => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(blob); });
const unb64 = async s => (await fetch(s)).blob();
function viewMe() {
  const p = S.profile, w = curWeight(), c = calc(p, w), T = targets();
  return `<div class="card hero"><h2>${svg('me')} ${p.name ? esc(p.name) : 'ملفي'}</h2>
    <div class="macros"><div class="mac"><b>${ar(p.age)}</b><span class="mut">سنة</span></div><div class="mac"><b>${ar(p.height)}</b><span class="mut">سم</span></div><div class="mac"><b>${ar(w)}</b><span class="mut">كجم</span></div></div>
    <div class="mut" style="margin-top:10px">${p.sex === 'm' ? 'ذكر' : 'أنثى'} · ${ACT[p.act].t} · ${GOALS[p.goal].t}</div>
    <button class="btn sec" id="editP">تعديل بياناتي</button></div>
  <div class="card"><h2>${svg('bolt')} أهدافك المحسوبة</h2>
    <div class="macros"><div class="mac"><b>${ar(T.kcal)}</b><span class="mut">سعر</span></div><div class="mac"><b>${ar(T.protein)}</b><span class="mut">بروتين جم</span></div><div class="mac"><b>${ar(c.carbs)}/${ar(c.fat)}</b><span class="mut">كارب/دهون</span></div></div>
    <div class="formula">${esc(explain(p, w))}</div>
    <label class="f">تعديل يدوي (سيبه فاضي للحساب التلقائي)</label>
    <form id="ovForm"><div class="row"><input name="k" inputmode="numeric" placeholder="سعرات" value="${p.ovK || ''}"><input name="p" inputmode="numeric" placeholder="بروتين جم" value="${p.ovP || ''}"></div><button class="btn sec">احفظ</button></form></div>
  <div class="card"><h2>${svg('bolt')} المساعد الذكي (Gemini)</h2>
    <div class="mut">بيفعّل تصوير الوجبة وشات المساعد. محتاج مفتاح Google AI Studio مجاني بتاعك أنت:<br>1) افتح aistudio.google.com/apikey 2) Create API key 3) انسخه وحطه هنا.</div>
    <form id="keyForm"><div class="row"><input type="password" name="k" placeholder="${getKey() ? 'المفتاح محفوظ (••••' + esc(getKey().slice(-4)) + ')' : 'الصق المفتاح هنا'}" autocomplete="off"></div>
    <div class="row"><button class="btn">احفظ المفتاح</button><button class="btn sec" type="button" id="keyTest">جرّب المفتاح</button>${getKey() ? '<button class="btn del" type="button" id="keyDel">امسح</button>' : ''}</div></form>
    <div id="keyMsg" class="mut"></div>
    <div class="note">المفتاح بيتخزن على موبايلك بس، مش في الكود ومش في النسخة الاحتياطية. الصور والرسائل بتتبعت لـ Google للتحليل، وفي الحصة المجانية جوجل ممكن تستخدمها لتحسين منتجاتها. التقديرات تقريبية.</div></div>
  <div class="card"><h2>${svg('shield')} نسخة احتياطية</h2>
    <div class="mut">كل بياناتك على موبايلك بس. لو مسحت بيانات المتصفح أو غيرت الموبايل هتضيع، فاعمل نسخة كل فترة واحفظها في Google Drive.</div>
    <div class="row"><button class="btn" id="exp">حمّل نسخة (بيانات + صور)</button></div>
    <div class="row"><input type="file" id="imp" accept="application/json,.json"></div>
    <div class="mut">الاستيراد بيضيف على اللي موجود ومش بيمسح.</div>
    <div class="row"><button class="btn sec" id="persist">اطلب تخزين دائم</button></div><div id="pst" class="mut"></div></div>
  <div class="card"><h2>مسح كل حاجة</h2><button class="btn del" id="wipe" style="width:100%">امسح كل البيانات والصور</button></div>`;
}
function bindMe() {
  $('#editP').onclick = () => startOb(true);
  $('#keyForm').onsubmit = e => { e.preventDefault(); const k = e.target.k.value.trim(); if (!k) return; localStorage.setItem(GK, k); $('#keyMsg').textContent = 'اتحفظ على الموبايل.'; setTimeout(render, 600); };
  if ($('#keyDel')) $('#keyDel').onclick = () => { localStorage.removeItem(GK); render(); };
  $('#keyTest').onclick = async () => { $('#keyMsg').textContent = '...'; try { const r = await gemini([{ text: 'Reply with JSON {"ok":true}' }]); $('#keyMsg').textContent = r && r.ok ? '✓ المفتاح شغال.' : 'اتقبل لكن الرد غريب.'; } catch (e) { $('#keyMsg').textContent = aiErr(e); } };
  $('#ovForm').onsubmit = e => { e.preventDefault(); S.profile.ovK = num(e.target.k.value) || 0; S.profile.ovP = num(e.target.p.value) || 0; save(); render(); toast('اتحفظ'); };
  $('#exp').onclick = async () => {
    const photos = await Promise.all((await photoAll()).map(async p => ({ id: p.id, date: p.date, data: await b64(p.blob) })));
    const blob = new Blob([JSON.stringify({ app: 'fit', v: 2, S, photos })], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'fitness-backup-' + today() + '.json';
    document.body.appendChild(a); a.click(); a.remove(); toast('اتحملت النسخة');
  };
  $('#imp').onchange = async e => {
    try {
      const j = JSON.parse(await e.target.files[0].text());
      if (j.app !== 'fit') throw new Error('x');
      for (const k of ['meals', 'weights', 'workouts']) { const ids = new Set(S[k].map(x => x.id)); (j.S[k] || []).forEach(x => { if (!ids.has(x.id)) S[k].push(x); }); }
      if (j.S.settings) S.settings = j.S.settings;
      if (j.S.profile && !S.profile) S.profile = j.S.profile;
      save();
      const ex = new Set((await photoAll()).map(p => p.id));
      for (const p of j.photos || []) if (!ex.has(p.id)) await photoPut({ id: p.id, date: p.date, blob: await unb64(p.data) });
      toast('اتستورد'); render();
    } catch (err) { toast('الملف ده مش نسخة صحيحة'); }
  };
  $('#persist').onclick = async () => {
    const ok = navigator.storage && navigator.storage.persist ? await navigator.storage.persist() : false;
    $('#pst').textContent = ok ? 'تمام، التخزين محمي من المسح التلقائي.' : 'المتصفح ما وافقش. ثبّت التطبيق على الشاشة الرئيسية وجرب تاني.';
  };
  $('#wipe').onclick = async () => {
    if (!confirm('هتمسح كل حاجة. متأكد؟')) return; if (!confirm('آخر تأكيد: مفيش رجوع.')) return;
    S = defaults(); save(); localStorage.removeItem(GK); for (const p of await photoAll()) await photoDel(p.id); location.reload();
  };
}


// ---------- AI (user's own Gemini key, stored only on this phone) ----------
const GK = 'fit.gkey';
const MODELS = ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'];
const getKey = () => localStorage.getItem(GK) || '';
async function gemini(parts, system, history) {
  const key = getKey();
  if (!key) throw new Error('NOKEY');
  const contents = (history || []).concat([{ role: 'user', parts }]);
  const body = { contents, generationConfig: { responseMimeType: 'application/json', temperature: 0.2 } };
  if (system) body.systemInstruction = { parts: [{ text: system }] };
  let lastErr;
  for (const m of MODELS) {
    let r;
    try { r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + m + ':generateContent', { method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(body) }); }
    catch (e) { throw new Error('NET'); }
    if (r.status === 404) { lastErr = new Error('MODEL'); continue; }
    if (r.status === 400 || r.status === 403) { const j = await r.json().catch(() => ({})); throw new Error(/API key|API_KEY|permission/i.test(JSON.stringify(j)) ? 'BADKEY' : 'BAD:' + ((j.error && j.error.message) || r.status)); }
    if (r.status === 429) throw new Error('QUOTA');
    if (!r.ok) throw new Error('HTTP' + r.status);
    const j = await r.json();
    const txt = ((j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts) || []).filter(p => !p.thought && p.text).map(p => p.text).join('');
    if (!txt) throw new Error('EMPTY');
    const clean = txt.trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
    try { return JSON.parse(clean); } catch (e) { throw new Error('EMPTY'); }
  }
  throw lastErr || new Error('MODEL');
}
function aiErr(e) {
  const m = String(e.message || e);
  if (m === 'NOKEY') return 'محتاج مفتاح Gemini الأول. حطه من تبويب "أنا" > المساعد الذكي.';
  if (m === 'BADKEY') return 'المفتاح مش مقبول. اتأكد إنك نسخته كامل من Google AI Studio.';
  if (m === 'QUOTA') return 'خلصت الحصة المجانية دلوقتي (أو بتبعت بسرعة). استنى شوية وجرب تاني.';
  if (m === 'NET') return 'مفيش اتصال بالإنترنت أو الخدمة مش مفتوحة من شبكتك.';
  if (m === 'MODEL') return 'الموديل مش متاح بالمفتاح ده حاليا.';
  if (m === 'EMPTY') return 'الرد جه غير مفهوم. جرب تاني.';
  return 'حصلت مشكلة: ' + m.slice(0, 120);
}
function imgB64(file) {
  return new Promise((res, rej) => {
    const img = new Image(), u = URL.createObjectURL(file);
    img.onload = () => {
      const k = Math.min(1, 1024 / Math.max(img.width, img.height)), c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(u);
      res(c.toDataURL('image/jpeg', 0.8).split(',')[1]);
    };
    img.onerror = () => { URL.revokeObjectURL(u); rej(new Error('img')); };
    img.src = u;
  });
}
async function scanMeal(file) {
  const note = $('#scanNote');
  if (!getKey()) { note.innerHTML = '<div class="note">محتاج مفتاح Gemini الأول: تبويب "أنا" > المساعد الذكي.</div>'; return; }
  note.innerHTML = '<div class="note">بحلل الصورة...</div>';
  try {
    const data = await imgB64(file);
    const sys = 'You estimate nutrition from a photo of a meal, typical Egyptian portions in mind. Reply ONLY with JSON: {"name":"short Arabic meal name","kcal":number,"p":number,"c":number,"f":number,"items":["Arabic item with rough amount"],"confidence":"low|medium|high"}. p=protein grams, c=carbs grams, f=fat grams. If the image is not food, reply {"error":"not_food"}.';
    const r = await gemini([{ text: 'قدّر السعرات والماكروز للوجبة في الصورة.' }, { inlineData: { mimeType: 'image/jpeg', data } }], sys);
    if (r.error || !(num(r.kcal) >= 0)) { note.innerHTML = '<div class="note">مش باين أكل في الصورة. جرب صورة أوضح.</div>'; return; }
    const fm = $('#mealForm');
    fm.name.value = r.name || 'وجبة'; fm.kcal.value = Math.round(num(r.kcal)); fm.p.value = Math.round(num(r.p) || 0); fm.c.value = Math.round(num(r.c) || 0); fm.f.value = Math.round(num(r.f) || 0);
    note.innerHTML = `<div class="note"><b>تقدير تقريبي</b> من الذكاء الاصطناعي (ثقة: ${{ low: 'قليلة', medium: 'متوسطة', high: 'عالية' }[r.confidence] || 'غير معروفة'}). ${(r.items || []).map(esc).join('، ')}<br>راجع الأرقام وعدّلها لو محتاج، وبعدين دوس "أضف الوجبة".</div>`;
    fm.scrollIntoView({ behavior: 'smooth', block: 'center' });
  } catch (e) { note.innerHTML = `<div class="note">${esc(aiErr(e))}</div>`; }
}

// ---------- chat assistant ----------
let chatHist = [], chatMsgs = [], chatOpen = false;
function ctxText() {
  const T = targets(), ms = S.meals.filter(m => m.date === day), ws = S.workouts.filter(w => w.date === day);
  return `Today's date: ${today()}. Selected day in the app: ${day}. Daily targets: ${T.kcal} kcal, protein ${T.protein} g, carbs ${T.carbs} g, fat ${T.fat} g. Latest weight: ${curWeight()} kg.
Meals on the selected day: ${JSON.stringify(ms.map(m => ({ id: m.id, name: m.name, kcal: m.kcal, p: m.p, c: m.c, f: m.f, type: m.type })))}
Workouts on the selected day: ${JSON.stringify(ws.map(w => ({ id: w.id, exercise: w.exercise, sets: w.sets })))}`;
}
const CHAT_SYS = `You are the assistant inside a personal Arabic fitness tracking app. The user writes in Egyptian Arabic. Reply ONLY with JSON: {"reply":"short friendly Egyptian Arabic answer","actions":[...]}.
Allowed actions (use only what the user clearly asked for; if details are missing, ask in reply and return no actions):
{"type":"add_meal","name":str,"kcal":num,"p":num,"c":num,"f":num,"meal_type":"فطار|غداء|عشا|سناك","date":"YYYY-MM-DD optional"}  (estimate macros yourself if the user gave only a food; say they are approximate)
{"type":"add_set","exercise":str,"kg":num,"reps":int,"date":"YYYY-MM-DD optional"}
{"type":"add_weight","kg":num,"date":"YYYY-MM-DD optional"}
{"type":"delete_meal","id":"meal id from context"}
{"type":"delete_workout","id":"workout id from context"}
Never invent ids. You can answer questions about the day's totals from the context. Keep replies under 3 sentences.`;
function applyAction(a) {
  const d = /^\d{4}-\d{2}-\d{2}$/.test(a.date || '') ? a.date : day;
  if (a.type === 'add_meal') {
    const m = { id: uid(), date: d, type: MEALT.includes(a.meal_type) ? a.meal_type : selType, name: String(a.name || 'وجبة').slice(0, 80), kcal: Math.max(0, num(a.kcal) || 0), p: num(a.p) || 0, c: num(a.c) || 0, f: num(a.f) || 0 };
    S.meals.push(m); save();
    return { text: `أضفت وجبة: ${m.name} (${Math.round(m.kcal)} سعر، ب ${r1(m.p)} ك ${r1(m.c)} د ${r1(m.f)}) - تقريبي`, undo: () => { S.meals = S.meals.filter(x => x.id !== m.id); } };
  }
  if (a.type === 'add_set') {
    const kg = num(a.kg), reps = parseInt(a.reps, 10), name = String(a.exercise || '').trim();
    if (!name || !isFinite(kg) || !(reps > 0)) return { text: 'ما قدرتش أضيف السيت: بيانات ناقصة' };
    let w = S.workouts.find(x => x.date === d && x.exercise === name), made = false;
    if (!w) { w = { id: uid(), date: d, exercise: name, sets: [] }; S.workouts.push(w); made = true; }
    w.sets.push({ kg, reps }); save();
    return { text: `أضفت سيت: ${name} ${kg}×${reps}`, undo: () => { w.sets.pop(); if (!w.sets.length) S.workouts = S.workouts.filter(x => x !== w); } };
  }
  if (a.type === 'add_weight') {
    const kg = num(a.kg); if (!(kg > 20 && kg < 400)) return { text: 'وزن غير صحيح' };
    const old = S.weights.find(w => w.date === d); S.weights = S.weights.filter(w => w.date !== d);
    const n = { id: uid(), date: d, kg }; S.weights.push(n); save();
    return { text: `سجلت وزنك ${kg} كجم`, undo: () => { S.weights = S.weights.filter(w => w !== n); if (old) S.weights.push(old); } };
  }
  return null;
}
function openChat() {
  chatOpen = true; let el = $('#chat');
  if (!el) { el = document.createElement('div'); el.id = 'chat'; document.body.appendChild(el); }
  el.style.display = 'flex'; paintChat();
}
function paintChat() {
  const el = $('#chat'); if (!el) return;
  el.innerHTML = `<div class="chh"><b>المساعد</b><button id="chX" class="btn sec small" style="margin:0">إغلاق</button></div>
  <div class="chm" id="chm">${chatMsgs.length ? '' : '<div class="mut" style="text-align:center;margin-top:20px">اكتب زي: "ضيف لي طبق كشري" أو "سجلت بنش 60×10" أو "امسح آخر وجبة".<br>الإضافة بتتنفذ على طول وفيها زرار تراجع. المسح بيطلب تأكيدك.</div>'}
  ${chatMsgs.map((m, i) => m.k === 'u' ? `<div class="bub u">${esc(m.t)}</div>` : m.k === 'a' ? `<div class="bub a">${esc(m.t)}</div>` : m.k === 'ok' ? `<div class="bub s">${esc(m.t)} ${m.undo ? `<a href="#" data-undo="${i}">تراجع</a>` : ''}</div>` : m.k === 'del' ? `<div class="bub s">${esc(m.t)} ${m.done ? '(اتمسح)' : `<a href="#" data-conf="${i}">تأكيد المسح</a>`}</div>` : `<div class="bub e">${esc(m.t)}</div>`).join('')}</div>
  <form id="chF" class="chf"><input id="chI" placeholder="اكتب أو سجّل صوت..." autocomplete="off"><button type="button" class="btn sec mic" data-mic="#chI" data-send="1" aria-label="تسجيل صوتي">🎤</button><button class="btn small" style="margin:0">إرسال</button></form>`;
  $('#chX').onclick = () => { chatOpen = false; el.style.display = 'none'; render(); };
  $('#chF').onsubmit = sendChat;
  el.querySelectorAll('[data-undo]').forEach(a => a.onclick = ev => { ev.preventDefault(); const m = chatMsgs[a.dataset.undo]; if (m.undo) { m.undo(); m.undo = null; save(); } paintChat(); });
  el.querySelectorAll('[data-conf]').forEach(a => a.onclick = ev => { ev.preventDefault(); const m = chatMsgs[a.dataset.conf]; m.run(); m.done = true; save(); paintChat(); });
  const mm = $('#chm'); mm.scrollTop = mm.scrollHeight;
}
async function sendChat(e) {
  e.preventDefault(); const inp = $('#chI'), t = inp.value.trim(); if (!t) return;
  chatMsgs.push({ k: 'u', t }); paintChat();
  if (!getKey()) { chatMsgs.push({ k: 'e', t: aiErr(new Error('NOKEY')) }); return paintChat(); }
  chatMsgs.push({ k: 'a', t: '...' }); paintChat();
  try {
    const hist = chatHist.slice(-8);
    const r = await gemini([{ text: ctxText() + '\n\nUser: ' + t }], CHAT_SYS, hist);
    chatMsgs.pop();
    chatHist.push({ role: 'user', parts: [{ text: t }] }, { role: 'model', parts: [{ text: JSON.stringify(r) }] });
    if (r.reply) chatMsgs.push({ k: 'a', t: String(r.reply) });
    for (const a of (Array.isArray(r.actions) ? r.actions.slice(0, 5) : [])) {
      if (a.type === 'delete_meal') { const m = S.meals.find(x => x.id === a.id); if (m) chatMsgs.push({ k: 'del', t: 'مسح الوجبة: ' + m.name, run: () => { S.meals = S.meals.filter(x => x.id !== m.id); } }); }
      else if (a.type === 'delete_workout') { const w = S.workouts.find(x => x.id === a.id); if (w) chatMsgs.push({ k: 'del', t: 'مسح التمرين: ' + w.exercise, run: () => { S.workouts = S.workouts.filter(x => x.id !== w.id); } }); }
      else { const o = applyAction(a); if (o) chatMsgs.push({ k: 'ok', t: o.text, undo: o.undo }); }
    }
  } catch (err) { chatMsgs.pop(); chatMsgs.push({ k: 'e', t: aiErr(err) }); }
  paintChat();
}

// ---------- voice input (mic next to text fields) ----------
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let micCur = null;
function micStop() {
  if (!micCur) return;
  const c = micCur;
  if (c.type === 'speech') {
    c.active = false; c.stopping = true;
    try { c.rec && c.rec.stop(); } catch (e) { micSpeechEnd(c); }
  } else { micCur = null; try { c.stop(); } catch (e) {} }
}
function micDone(btn) { btn.classList.remove('rec'); btn.textContent = '🎤'; }
function micSpeechEnd(s) {
  if (micCur !== s) return;
  if (s.active && !s.error) {
    // Some browsers end a recognition session after silence. Restart it without
    // finishing the user's recording; keep final text across each session.
    try { micSpeechStart(s); return; } catch (e) { s.error = 'start'; }
  }
  micCur = null; micDone(s.btn);
  if (s.error) micErr(s.error);
  else micFill(s.inp, s.parts.join(' ').trim(), s.send);
}
function micSpeechStart(s) {
  const r = new SR(); r.lang = 'ar-EG'; r.interimResults = true; r.maxAlternatives = 1; r.continuous = true;
  r._parts = [];
  r.onresult = e => {
    for (let i = e.resultIndex || 0; i < e.results.length; i++) if (e.results[i].isFinal) r._parts[i] = e.results[i][0].transcript.trim();
  };
  r.onerror = e => {
    if (e.error === 'no-speech') return; // silence ends this session on some browsers, then onend restarts it
    if (e.error !== 'aborted') s.error = e.error;
  };
  r.onend = () => {
    if (!r._finalized) { r._finalized = true; s.parts.push(...r._parts.filter(Boolean)); }
    micSpeechEnd(s);
  };
  s.rec = r; r.start();
}
function micFill(inp, text, send) {
  text = (text || '').trim(); if (!text) return toast('ما سمعتش حاجة، جرب تاني');
  inp.value = inp.value && !send ? inp.value.trim() + ' ' + text : text;
  inp.dispatchEvent(new Event('input', { bubbles: true }));
  if (send && inp.form) { if (inp.form.requestSubmit) inp.form.requestSubmit(); else inp.form.dispatchEvent(new Event('submit', { cancelable: true })); }
}
function micErr(c) {
  const m = { 'not-allowed': 'اسمح للمتصفح يستخدم الميكروفون وجرب تاني', 'service-not-allowed': 'اسمح للمتصفح يستخدم الميكروفون وجرب تاني', 'no-speech': 'ما سمعتش حاجة، جرب تاني', 'network': 'التعرف على الصوت محتاج إنترنت', 'audio-capture': 'مفيش ميكروفون شغال' };
  toast(m[c] || 'التسجيل ما اشتغلش (' + c + ')');
}
function startMic(btn) {
  if (micCur) { micStop(); return; }
  const inp = document.querySelector(btn.dataset.mic); if (!inp) return;
  const send = !!btn.dataset.send;
  btn.classList.add('rec'); btn.textContent = '⏹';
  if (SR) {
    const s = { type: 'speech', btn, inp, send, active: true, stopping: false, parts: [], rec: null, error: null };
    micCur = s;
    try { micSpeechStart(s); } catch (e) { micCur = null; micDone(btn); micErr('start'); }
    return;
  }
  // fallback: record audio and transcribe with the user's own Gemini key
  if (!navigator.mediaDevices || !window.MediaRecorder) { micDone(btn); return toast('المتصفح ده مش بيدعم التسجيل الصوتي. افتح التطبيق من Chrome'); }
  if (!getKey()) { micDone(btn); return toast('المتصفح ده مفيهوش تعرف على الصوت. افتح من Chrome أو حط مفتاح Gemini'); }
  navigator.mediaDevices.getUserMedia({ audio: true }).then(stream => {
    const rec = new MediaRecorder(stream), chunks = [];
    rec.ondataavailable = e => chunks.push(e.data);
    rec.onstop = async () => {
      stream.getTracks().forEach(t => t.stop()); micCur = null; btn.textContent = '…';
      try {
        const blob = new Blob(chunks, { type: rec.mimeType || 'audio/webm' });
        const b64 = await new Promise(res => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(',')[1]); fr.readAsDataURL(blob); });
        const r = await gemini([{ inlineData: { mimeType: (rec.mimeType || 'audio/webm').split(';')[0], data: b64 } }, { text: 'Transcribe this speech exactly (Egyptian Arabic or English). Reply JSON: {"text":"..."}' }]);
        micFill(inp, r.text, send);
      } catch (e) { toast(aiErr(e)); }
      micDone(btn);
    };
    micCur = rec; rec.start();
  }).catch(() => { micDone(btn); micErr('not-allowed'); });
}
document.addEventListener('click', e => { const b = e.target.closest && e.target.closest('.mic'); if (b) { e.preventDefault(); startMic(b); } });

// ---------- shell ----------
const TABS = [['home', 'الرئيسية'], ['food', 'الأكل'], ['work', 'التمرين'], ['weight', 'الوزن'], ['progress', 'التقدم'], ['me', 'أنا']];
function showShell() {
  $('#hdr').style.display = ''; $('#tabs').style.display = '';
  $('#tabs').innerHTML = TABS.map(([k, t]) => `<button data-tab="${k}">${svg(k)}<span>${t}</span></button>`).join('');
  document.querySelectorAll('#tabs button').forEach(b => b.onclick = () => { tab = b.dataset.tab; window.scrollTo(0, 0); render(); });
}
async function render() {
  if (!S.profile) { if (!ob) startOb(false); return; }
  const app = $('#app'), scroll = window.scrollY;
  if (tab === 'home') { app.innerHTML = viewHome(); document.querySelectorAll('[data-go]').forEach(b => b.onclick = e => { e.preventDefault(); tab = b.dataset.go; window.scrollTo(0, 0); render(); }); }
  else if (tab === 'food' || tab === 'work') { app.innerHTML = viewToday(tab); bindToday(); }
  else if (tab === 'weight') { app.innerHTML = viewWeight(); bindWeight(); }
  else if (tab === 'photos') { app.innerHTML = await viewPhotos(); bindPhotos(); }
  else if (tab === 'progress') app.innerHTML = viewProgress();
  else { app.innerHTML = viewMe(); bindMe(); }
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
  if (!$('#fab')) { const f = document.createElement('button'); f.id = 'fab'; f.innerHTML = svg('chat'); f.onclick = openChat; document.body.appendChild(f); }
  $('#hdrDate').textContent = fmtDate(today());
  $('#hdrSub').textContent = S.profile.name ? 'أهلا يا ' + S.profile.name : 'تابع تمرينك وأكلك';
  window.scrollTo(0, scroll);
}
if (S.profile) showShell();
render();
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').then(r => r.update()).catch(() => {}));
  let had = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (had && !ob) location.reload(); had = true; });
                                                           }
