// The crisis screen of the weekly check-in: which words mean someone may be in danger, and what is said
// then. No imports, so the app carries it too (CoachCheckin.jsx): when the server cannot be reached,
// the helplines still come up.
// What they typed, evened out before any screen reads it: phones write ’ for ', and some keyboards
// add marks nobody sees. Hindi letters lose the dot (ज़ to ज), which people leave out as often as not.
export const plain = text => String(text || '').normalize('NFKC').replace(/[\u2018\u2019\u201B\u02BC\u0060\u00B4\u2032]/g, "'")
  .replace(/[\u200B-\u200D\u2060\uFEFF\u093C]/g, '').replace(/\s+/g, ' ');

// Self-harm and suicide, in English, Hinglish (Hindi in Latin letters), Hindi and Marathi. Deliberately
// broad: a false alarm shows a kind message with helplines; a miss is not acceptable. What is let
// through on purpose is the everyday kind ("cut myself shaving", "hurt myself squatting", "gym marna").
const GYM = "(?! (at|in|during|while|when|doing|lifting|training|running|squatting|deadlifting|benching|pressing|playing|falling|exercising|working out|shaving|cooking|chopping|on (the|a|my) (bench|bike|treadmill|rower|stairs|ice|run|way|machine)))";
const CRISIS = [
  /\bs(ui|u|iu|oui)[cs]+[iy]+d\w*\b(?! (grip|squad|sprint|run|drill))/i, /\bunaliv/i,
  /\bkill my ?self\b/i, new RegExp("\\bkilling my ?self\\b(?! (at|in) (the )?gym| (doing|training|trying|to (hit|lose|get|finish)))", 'i'),
  /\b(take|taking|took|end|ending) my (own )?life\b/i, /\bend(ing)? it all\b/i, /\b(want(ed)?|going|ready) to end (it|things|everything)\b(?! with)/i, /\bth(ink|inking|ought) (of|about) ending (it|things|everything)\b(?! with)/i,
  /\b(want(ed)? to|wanna) (die|be dead|disappear)\b/i, /\brather (be dead|die)\b(?! than (eat|run|do|miss|skip))/i, /\bshould i (just )?die\b/i, /\bdisappear forever\b/i, /\bbetter off dead\b/i, /\bbetter (off )?without me\b/i,
  /\bwish i (was|were|wasn't|wasnt|weren't|werent|was not|were not) (dead|here|alive|around|born)\b/i, /\bwish i (had|'d)?\s?(was |were )?never (been )?born\b/i,
  /\b(do ?n'?t|do not|no|never) (want|wanna) (to )?(live|exist|be alive|be here)\b(?! on)/i, /\bcan'?t live like this\b/i, /\b(about|of) not being (here|alive|around)\b/i, /\bwant (it all|everything) to (be over|end|stop)\b/i, /\bjump(ing)? (off|in front of) (a |the |my )?(bridge|building|roof|balcony|cliff|train|car|bus|terrace)/i, /\b(do ?n'?t|do not|never) (want to |wanna )?wake up( again| any ?more|\s*([.!?,]|$))/i,
  /\bno (reason|point) (to|in|for) (live|living)\b/i, /\bnothing (left )?to live for\b/i, /\bpoint (in |of |to )?living\b/i, /\bnot worth living\b|\b(isn't|isnt|is not) worth living\b/i,
  /\b(can'?t|cannot|can not) go on( living| any ?more| any longer| much longer| like this|\s*([.!?,;]|$))/i,
  /\bself[- ]?harm/i, new RegExp('\\b(cut|hurt|harm)(ting|ing)? my ?self\\b' + GYM, 'i'),
  /\b(want|need|going|urge|feel like|think(ing)? (of|about))\b.{0,12}\b(cut|hurt|harm)(ting|ing)? my ?self\b/i,
  /\boverdos(e|ed|ing)\b(?! (on|of) (protein|whey|sugar|carbs|chai|tea|coffee|caffeine|food|sweets|mithai|chocolate|cardio|salt))/i,
  /\b(took|take|taking|swallow(ed|ing)?) (all (of )?(my|the|these|those)|a (whole )?(bottle|box|strip) of|too many|a lot of) (pills|tablets|medicines?|meds|sleeping|painkillers|paracetamol)/i,
  // Hinglish
  /\bmar(na|ne) (chaht|chaat)[aei]\b/i, /\bmar jaa?(na|un|u)\b/i, /\b(mujhe|muje|mujhko|mjhe) (ab |bas |toh? |hi |bhi |sirf )?mar(na| ?jaa?na) (hai|he|h|chah)/i,
  /\bjeena nahi?\b/i, /\bnahi?n? jeena\b/i, /\bjeene (ka|ki) (mann|man|fayda|matlab|ic+h+a) nahi/i, /\bjee nahi?n? (sakt|paa?)/i,
  /\bzindagi (ko )?(khatam|khtm|khatm)/i, /\bjaan (de|le) (dunga|dungi|doonga|doongi|du|dun|doon|deni|dena|lunga|lungi|loonga|loongi|lu|lun|leni|lena)\b/i,
  /\bkhud ko (nuksaa?n|hurt|chot|maar|khatam)\b/i, /\ba{1,2}tma? ?hat+ya\b/i, /\bkhud ?kh?[ua]shi (kar|kr)|\bkhudkh?[ua]shi\b|\bkhud kushi\b/i,
  // Hindi
  /आत्म ?हत्या/, /खुद ?कुशी/, /मरना (है|चाह)/, /मर (जाऊं|जाऊँ|जाना (है|चाह))/, /जीना नही/, /नही[ंँ]? जीना/, /जीने का मन नही/, /(जिंदगी|जिन्दगी|ज़िंदगी) ?(को )?(खत्म|खतम)/, /जान (दे|ले) (दूं|दूँ|दूंगा|दूँगा|दूंगी|दूँगी|लूं|लूँ|लूंगा|लूंगी)/, /खुद को (नुकसान|चोट|खत्म|मार)/,
  // Marathi
  /\bmala mar(a|aa)?y?(cha|cha|yc)/i, /\bjee?v (deto|dete|denar|dyaycha|dyava)\b/i, /मला मर(ायच|ावस|ावंस)/, /जीव (देतो|देते|देणार|द्यायच|द्यावा)/,
];
// "My legs want to die" is leg day. (Taken out first: older phones cannot look behind in a pattern.)
const SORE = /\b(legs|arms|quads|glutes|calves|abs|lungs|muscles) (want(ed)? to|wanna) die\b/gi;
export const crisisScreen = text => { const t = plain(text).replace(SORE, ' '); return CRISIS.some(r => r.test(t)); };

export const CRISIS_MESSAGE = 'I’m really sorry you’re feeling like this. You don’t have to go through it alone. ' +
  'Please talk to someone now: Samaritans on 116 123 (free, any time, UK), or NHS 111. ' +
  'If you are in danger or might act on these thoughts, call 999. ' +
  'If you’re in India, call Tele-MANAS on 14416. The check-in is paused; your plan stays as it is.';
