// Lowercase letters and spaces only, so every character is on the main
// iPhone letter layer (no shift or number-layer switching needed).
export const PROMPTS = [
  'the quick brown fox jumps over the lazy dog',
  'pack my box with five dozen liquor jugs',
  'how vexingly quick daft zebras jump',
  'sphinx of black quartz judge my vow',
  'see you in a few minutes i am almost there',
  'can you pick up some milk on the way home',
  'sounds good let me know when you are free',
  'i will call you back after my meeting',
  'running a little late be there soon',
  'thanks so much that was really helpful',
  'what time works best for you tomorrow',
  'just finished dinner want to watch a movie',
  'the weather looks great for a walk today',
  'did you get my last message about the trip',
  'happy birthday hope you have a wonderful day',
  'please send me the address when you can',
  'we should grab coffee sometime next week',
  'my phone keyboard keeps hitting the wrong letter',
  'typing fast on glass takes a lot of practice',
  'every keystroke here is logged for the tap map',
];

// Drills that hammer frequently confused neighbours.
export const DRILLS = {
  'top row': 'were quiet type pity pour wipe tire your rope quote',
  'home row': 'add salad flask glass dash half shall jag lash fads',
  'bottom row': 'zinc vex cab bomb mix numb calm van box comb',
  'neighbours': 'nm mn bn vb as sa op po io oi er re ui iu',
};

export function randomPrompt(exclude) {
  const pool = PROMPTS.filter((p) => p !== exclude);
  return pool[Math.floor(Math.random() * pool.length)];
}

// Common words used to build letter practice. Every letter appears in several.
const COMMON = `the be to of and a in that have it for not on with he as you do at this but his by from they we say her
she or an will my one all would there their what so up out if about who get which go me when make can like time no just
him know take people into year your good some could them see other than then now look only come its over think also back
after use two how our work first well way even new want because any these give day most us great very need between
quick brown fox jumps lazy dog pack box five dozen liquor jugs vexingly daft zebras jump sphinx black quartz judge vow
zero zone zip quiz fizz jazz puzzle lizard blaze maze prize size frozen amazing
quite quiet queen quest quote equal square request quality question
jacket jelly join joke juice jungle major object enjoy project subject
extra next text exact expect example relax mix six fix box tax
keep keys kind king kick knock knee kitchen ticket market thank
vote very visit voice value every never level given over seven
young yellow yes yet year yard type eye try day way away
wish world water would wrong write wait walk week swim show slow
glass grass going great green girl gift give change huge
phone photo happy hope help hold home hour high hand which
milk mile mind move much many money moment summer
new news night nine none noon open often only into window
please place plan play paper people apple happen simple stop
right real road room rest ready return order rather around
sorry soon still start state small smile since sense miss less
bring black brown bubble number above maybe job baby bob
call come could cold cool cake back face dance nice once
dinner door down drive drink idea friend food find field fresh
lunch long late little light love last letter hello well
tomorrow today tired trip tea team table later little`;

export const WORDS = [...new Set([...COMMON.split(/\s+/), ...PROMPTS.flatMap((p) => p.split(' '))])].filter((w) => /^[a-z]+$/.test(w));
