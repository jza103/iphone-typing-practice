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
