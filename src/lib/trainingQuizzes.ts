import { load, save } from './storage';
import { STORAGE_KEYS } from './storageKeys';

/**
 * Training micro-quizzes + Work Ready score.
 *
 * One short quiz (3 questions, pass = at least 2 correct) per TFCP training
 * topic — topic strings match StaffTraining's TFCP_TOPICS exactly, so a pass
 * can be written as a normal competent training record and shows up in the
 * training matrix and verification pack with no schema change. Every attempt
 * (pass or fail) is kept under kaio-quiz-records-v1 as evidence; a fail never
 * creates a training record.
 *
 * Work Ready % = share of the 13 topics each staff member is competent in
 * (quiz pass or manager-recorded training), averaged across staff.
 * Content follows the MPI Template Food Control Plan basics (chilled ≤5°C,
 * hot ≥60°C, cook tiers 65°C/15min · 70°C/3min · 75°C/30s, reheat above 75°C, 2-hour/4-hour cooling, 48-hour sickness rule; S39-00006 via mpiRules).
 */

export interface QuizQuestion {
  question: string;
  options: string[];
  answerIndex: number;
  explanation: string;
}

export interface TopicQuiz {
  topic: string;
  questions: QuizQuestion[];
}

export const QUIZ_PASS_CORRECT = 2; // of 3

const q = (
  question: string,
  options: string[],
  answerIndex: number,
  explanation: string,
): QuizQuestion => ({ question, options, answerIndex, explanation });

export const TOPIC_QUIZZES: TopicQuiz[] = [
  {
    topic: 'Temperature control (fridge/chiller)',
    questions: [
      q('Chilled food in the fridge must be kept at…', ['10°C or colder', '5°C or colder', 'Just below room temperature'], 1, 'Chilled food is kept at 5°C or colder to slow bacteria growth.'),
      q('The temperature “danger zone” where bacteria grow fastest is…', ['5°C to 60°C', '0°C to 5°C', 'Above 75°C'], 0, 'Between 5°C and 60°C bacteria multiply quickly — keep food out of this zone.'),
      q('Your chiller reads 9°C at opening. What do you do?', ['Ignore it, it will come right', 'Record it, move food to a working chiller, tell the manager and note the corrective action', 'Turn the thermostat down and say nothing'], 1, 'Record the reading, protect the food, escalate, and write down what you did.'),
    ],
  },
  {
    topic: 'Cooking poultry & minced meat',
    questions: [
      q('Chicken is safely cooked when the thickest part reaches…', ['60°C', '65°C', '75°C'], 2, 'Cook poultry to at least 75°C in the thickest part.'),
      q('Why must minced meat be cooked right through, unlike a whole steak?', ['It tastes better', 'Bacteria from the surface get mixed through the mince', 'It is a council rule only'], 1, 'Mincing mixes surface bacteria through the meat, so the centre must reach 75°C.'),
      q('How do you check the centre temperature?', ['Touch it', 'Cut it and look at the colour only', 'Clean probe thermometer in the thickest part'], 2, 'Use a clean, sanitised probe in the thickest part — colour alone is not proof.'),
    ],
  },
  {
    topic: 'Cooling and freezing',
    questions: [
      q('Cooked food must cool from 60°C to 21°C within…', ['2 hours', '6 hours', 'Overnight'], 0, 'The 2-hour/4-hour rule: 60→21°C in 2 hours, then 21→5°C in 4 hours.'),
      q('The fastest safe way to cool a large pot of soup is…', ['Leave it on the bench', 'Shallow trays or an ice bath, then refrigerate', 'Put the hot pot straight in the chiller'], 1, 'Shallow containers and ice baths cool food quickly; a hot pot warms the whole chiller.'),
      q('Frozen food should be stored at…', ['0°C', '-5°C', '-18°C or colder'], 2, 'Keep frozen food at -18°C or colder.'),
    ],
  },
  {
    topic: 'Reheating food',
    questions: [
      q('Reheated food must reach…', ['Warm to touch', 'Above 75°C, steaming hot throughout', '60°C'], 1, 'Reheat to above 75°C throughout (exactly 75°C is not enough), and only reheat once.'),
      q('How many times can you reheat the same food?', ['Once', 'Twice', 'As often as needed'], 0, 'Reheat food only once — throw out leftovers that have already been reheated.'),
      q('Hot-held food (e.g. in a bain-marie) must stay at…', ['40°C or hotter', '50°C or hotter', '60°C or hotter'], 2, 'Hot holding is 60°C or hotter, checked regularly.'),
    ],
  },
  {
    topic: 'Food allergen management',
    questions: [
      q('A customer says they have a severe peanut allergy. You should…', ['Guarantee the dish is safe', 'Check the allergen register, tell the kitchen, and never guarantee — let them decide with the facts', 'Say everything is fine'], 1, 'Give accurate allergen information, alert the kitchen, and never guarantee a dish is safe.'),
      q('Which of these is a declarable allergen in NZ?', ['Sesame', 'Sugar', 'Salt'], 0, 'Sesame is one of the allergens that must be declared, along with milk, egg, peanut, tree nuts, soy, wheat/gluten, fish, shellfish, lupin and sulphites.'),
      q('To prevent allergen cross-contact you should…', ['Use the same tongs for everything', 'Wash hands, use clean utensils and surfaces for allergen-free orders', 'Just pick the nuts off the top'], 1, 'Clean hands, utensils and surfaces — removing the ingredient is not enough.'),
    ],
  },
  {
    topic: 'Thermometer calibration',
    questions: [
      q('In ice water, a correctly calibrated probe reads…', ['0°C', '5°C', '-5°C'], 0, 'Ice-point calibration: the probe should read 0°C in a slurry of ice and water.'),
      q('In boiling water at sea level, the probe should read about…', ['90°C', '100°C', '110°C'], 1, 'Boiling point is 100°C at sea level.'),
      q('Your probe reads 3°C in ice water. You should…', ['Keep using it and subtract 3', 'Adjust or replace it and record the check', 'Stop taking temperatures'], 1, 'Recalibrate or replace it, and record the calibration check.'),
    ],
  },
  {
    topic: 'Suppliers and receiving goods',
    questions: [
      q('A chilled delivery arrives at 12°C. You should…', ['Accept it, it will chill down', 'Reject it or follow the corrective action process and record it', 'Accept it if the driver is in a hurry'], 1, 'Chilled goods should arrive at 5°C or colder — reject or record a corrective action.'),
      q('Before accepting a delivery you check…', ['Only the invoice total', 'Temperature, packaging, use-by dates and condition', 'Nothing, the supplier is trusted'], 1, 'Check temperature, packaging integrity, dates and condition on every delivery.'),
      q('Food should only be bought from…', ['Anyone with a good price', 'Approved, registered suppliers', 'The supermarket clearance bin'], 1, 'Use approved suppliers who are registered for the food they supply.'),
    ],
  },
  {
    topic: 'Cleaning and sanitising',
    questions: [
      q('The correct order is…', ['Sanitise, then clean', 'Clean to remove dirt, then sanitise', 'Sanitising alone is enough'], 1, 'Cleaning removes dirt and grease; sanitiser only works on a clean surface.'),
      q('Sanitiser works best when…', ['Mixed extra strong', 'Used at the label dilution with the right contact time', 'Sprayed and wiped off instantly'], 1, 'Follow the label dilution and contact time — stronger is not better and can be unsafe.'),
      q('Food-contact surfaces should be cleaned and sanitised…', ['Weekly', 'Between tasks, after raw food, and at least every 4 hours in use', 'Only when they look dirty'], 1, 'Clean and sanitise between tasks and regularly during use, not just when visibly dirty.'),
    ],
  },
  {
    topic: 'Personal hygiene',
    questions: [
      q('You must wash your hands…', ['Only at the start of the shift', 'Before starting, after toilet, touching face/hair, handling raw food or rubbish, and regularly', 'Only if they look dirty'], 1, 'Wash hands at every change of task and after anything that can contaminate them.'),
      q('A proper hand wash takes about…', ['5 seconds, water only', '20 seconds with soap, then dry properly', 'A quick rinse'], 1, 'Soap, scrub for about 20 seconds, rinse and dry with a single-use towel.'),
      q('Jewellery and nail polish when handling food…', ['Are fine', 'Remove jewellery (plain wedding band excepted), keep nails short and clean, cover cuts', 'Only rings are a problem'], 1, 'Jewellery, long nails and uncovered cuts can contaminate food.'),
    ],
  },
  {
    topic: 'Health and sickness',
    questions: [
      q('You have vomiting and diarrhoea. You can return to food work…', ['As soon as you feel better', '48 hours after symptoms stop', 'The next day if you wear gloves'], 1, 'Stay away from food work until 48 hours after vomiting/diarrhoea symptoms stop.'),
      q('If you feel sick before a shift you should…', ['Come in and say nothing', 'Tell the manager before handling food', 'Just work on the till with food'], 1, 'Report illness to the manager — they decide what work is safe.'),
      q('An infected cut on your hand means…', ['Cover it and keep handling food', 'Tell the manager; you may need to stay off food handling', 'Wash it once and carry on'], 1, 'Infected cuts and sores must be reported and may exclude you from food handling.'),
    ],
  },
  {
    topic: 'Food storage and stock rotation',
    questions: [
      q('In the chiller, raw chicken goes…', ['Above ready-to-eat food', 'Below ready-to-eat food, covered and labelled', 'Anywhere it fits'], 1, 'Raw meat below ready-to-eat food so drips cannot contaminate it.'),
      q('Stock rotation means…', ['Newest stock used first', 'First in, first out — use oldest stock first', 'Rearranging shelves weekly'], 1, 'FIFO: first in, first out, checking use-by dates as you go.'),
      q('Food past its use-by date should be…', ['Used if it smells fine', 'Thrown out — use-by is a safety date', 'Frozen to extend it'], 1, 'Use-by is a safety date; do not use or freeze food past it.'),
    ],
  },
  {
    topic: 'Cross contamination prevention',
    questions: [
      q('After cutting raw chicken, before making a salad you must…', ['Wipe the board', 'Wash hands, and use a clean board and knife', 'Rinse the knife under the tap'], 1, 'Hands, board and knife all need cleaning and sanitising between raw and ready-to-eat food.'),
      q('Colour-coded boards help by…', ['Looking professional', 'Keeping raw meat, seafood and ready-to-eat food separate', 'Matching the kitchen'], 1, 'Separate boards and utensils stop bacteria moving from raw to ready-to-eat food.'),
      q('Tasting food to check seasoning: you should…', ['Use the stirring spoon', 'Use a clean spoon once, then wash it', 'Use your finger'], 1, 'One clean spoon per taste — never double-dip.'),
    ],
  },
  {
    topic: 'Complaint handling',
    questions: [
      q('A customer complains about feeling sick after eating. First you…', ['Argue it was not your food', 'Listen, apologise, record the details and tell the manager', 'Offer a refund and forget it'], 1, 'Record what they ate, when, and symptoms, and escalate to the manager.'),
      q('Complaint records should include…', ['Just the customer name', 'Food eaten, date/time, symptoms, action taken', 'Nothing written'], 1, 'Full details help spot patterns and show the verifier you acted.'),
      q('If several customers report the same illness you should…', ['Wait and see', 'Tell the manager immediately — it may need reporting to the council/health authority', 'Change the menu quietly'], 1, 'Multiple linked complaints can be an outbreak — escalate straight away.'),
    ],
  },
];

export const QUIZ_TOPICS = TOPIC_QUIZZES.map((t) => t.topic);

export function quizForTopic(topic: string): TopicQuiz | null {
  return TOPIC_QUIZZES.find((t) => t.topic === topic) ?? null;
}

export interface QuizResult {
  correct: number;
  total: number;
  passed: boolean;
  /** Per-question correctness, in question order. */
  perQuestion: boolean[];
}

export function scoreQuiz(topic: string, answers: (number | null)[]): QuizResult | null {
  const quiz = quizForTopic(topic);
  if (!quiz) return null;
  const perQuestion = quiz.questions.map(
    (question, i) => answers[i] === question.answerIndex,
  );
  const correct = perQuestion.filter(Boolean).length;
  return {
    correct,
    total: quiz.questions.length,
    passed: correct >= QUIZ_PASS_CORRECT,
    perQuestion,
  };
}

/* ------------------------------------------------------------------ */
/* Attempt records (localStorage, additive key — old data untouched)   */
/* ------------------------------------------------------------------ */

export interface QuizAttempt {
  id: string;
  staffId: string;
  staffName: string;
  topic: string;
  date: string; // yyyy-MM-dd
  correct: number;
  total: number;
  passed: boolean;
}

export function loadQuizAttempts(): QuizAttempt[] {
  const raw = load<QuizAttempt[]>(STORAGE_KEYS.quizRecords, []);
  return Array.isArray(raw) ? raw : [];
}

export function saveQuizAttempt(attempt: QuizAttempt): QuizAttempt[] {
  const updated = [attempt, ...loadQuizAttempts()];
  save(STORAGE_KEYS.quizRecords, updated);
  return updated;
}

/** Latest attempt per topic for one staff member. */
export function latestAttemptsByTopic(
  attempts: QuizAttempt[],
  staffId: string,
): Map<string, QuizAttempt> {
  const map = new Map<string, QuizAttempt>();
  for (const a of attempts) {
    if (a.staffId !== staffId) continue;
    const prev = map.get(a.topic);
    if (!prev || a.date >= prev.date) map.set(a.topic, a);
  }
  return map;
}

export function hasPassedQuiz(
  attempts: QuizAttempt[],
  staffId: string,
  topic: string,
): boolean {
  return attempts.some((a) => a.staffId === staffId && a.topic === topic && a.passed);
}

/* ------------------------------------------------------------------ */
/* Work Ready score                                                    */
/* ------------------------------------------------------------------ */

export interface WorkReadyStaff {
  staffId: string;
  staffName: string;
  competentTopics: number;
  totalTopics: number;
  percent: number;
  missingTopics: string[];
}

export interface WorkReady {
  /** Average across staff, 0–100. 0 when there are no staff. */
  percent: number;
  staffCount: number;
  perStaff: WorkReadyStaff[];
}

interface TrainingLike {
  staffId: string;
  topic: string;
  competent: boolean;
}

export function computeWorkReady(
  staff: { id: string; name: string }[],
  training: TrainingLike[],
  attempts: QuizAttempt[] = [],
): WorkReady {
  const perStaff = staff.map((s) => {
    const competent = new Set<string>();
    for (const t of training) {
      if (t.staffId === s.id && t.competent && QUIZ_TOPICS.includes(t.topic)) {
        competent.add(t.topic);
      }
    }
    for (const a of attempts) {
      if (a.staffId === s.id && a.passed) competent.add(a.topic);
    }
    const missingTopics = QUIZ_TOPICS.filter((t) => !competent.has(t));
    return {
      staffId: s.id,
      staffName: s.name,
      competentTopics: competent.size,
      totalTopics: QUIZ_TOPICS.length,
      percent: Math.round((competent.size / QUIZ_TOPICS.length) * 100),
      missingTopics,
    };
  });
  const percent = perStaff.length
    ? Math.round(perStaff.reduce((sum, s) => sum + s.percent, 0) / perStaff.length)
    : 0;
  return { percent, staffCount: staff.length, perStaff };
}
