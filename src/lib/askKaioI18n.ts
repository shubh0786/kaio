import { loadStr, saveStr } from './storage';

/**
 * Ask Kaio multi-language basics (English / te reo Māori / Spanish / Hindi).
 *
 * Scope is deliberately "basics": greeting, filter labels, the severe-allergy
 * warning and the answer templates. Menu item names (and categories) are
 * never translated — they stay exactly as the owner entered them. Common
 * question phrases in each language are normalised to English keywords by
 * normalizeAskQuestion so the existing menu parser can answer them; the
 * answer then comes back in the chosen language.
 */

export type AskLanguage = 'en' | 'mi' | 'es' | 'hi';

export const ASK_LANGUAGES: Array<{ id: AskLanguage; label: string; short: string; voiceLang: string }> = [
  { id: 'en', label: 'English', short: 'EN', voiceLang: 'en-NZ' },
  { id: 'mi', label: 'Te reo Māori', short: 'Te reo', voiceLang: 'mi-NZ' },
  { id: 'es', label: 'Español', short: 'Español', voiceLang: 'es-ES' },
  { id: 'hi', label: 'हिन्दी', short: 'हिन्दी', voiceLang: 'hi-IN' },
];

export const ASK_LANGUAGE_KEY = 'kaio-ask-language';

export function isAskLanguage(value: unknown): value is AskLanguage {
  return value === 'en' || value === 'mi' || value === 'es' || value === 'hi';
}

export function loadAskLanguage(): AskLanguage {
  const saved = loadStr(ASK_LANGUAGE_KEY, 'en');
  return isAskLanguage(saved) ? saved : 'en';
}

export function saveAskLanguage(language: AskLanguage): void {
  saveStr(ASK_LANGUAGE_KEY, language);
}

export interface AskStrings {
  greeting: string;
  subtitleCustomer: string;
  subtitleStaff: string;
  yourQuestion: string;
  customerQuestion: string;
  placeholder: string;
  ask: string;
  clear: string;
  tryLabel: string;
  examples: string[];
  refresh: string;
  menuFromLink: string;
  menuFromDevice: string;
  /** Customer subtitle when the link menu signature verified. */
  subtitleCustomerSigned: string;
  /** Customer subtitle when the link menu is unsigned/unverified. */
  subtitleCustomerUnverified: string;
  /** {venue} {date} — signed link provenance line. */
  menuSignedLine: string;
  /** {date} may be empty-ish; unverified link provenance line. */
  menuUnverifiedLine: string;
  /** {fingerprint} — compare-with-printed-card hint. */
  fingerprintHint: string;
  /** Verification-failed state (answers blocked). */
  menuFailedTitle: string;
  menuFailedBody: string;
  /** {date} — menu generated over 30 days ago. */
  menuStaleLine: string;
  /** {venue} — prominent venue heading for link menus. */
  venueMenuHeading: string;
  /** {date} */
  generatedOnLine: string;
  /** Customer list heading (no "approved" trust claim). */
  menuHeading: string;
  /** {shown} {total} customer count (no "approved" trust claim). */
  itemsCount: string;
  warningShort: string;
  warningSubCustomer: string;
  warningSubStaff: string;
  /** Long severe-allergy warning attached to every answer. */
  warning: string;
  filters: Record<string, string>;
  matchingItems: string;
  approvedMenu: string;
  approvedCount: string; // {shown} {total}
  noApprovedCustomer: string;
  noApprovedStaff: string;
  noMatchCard: string;
  ingredients: string;
  contains: string; // card tag prefix: "Contains {allergen}"
  mayContain: string;
  noAllergensListed: string;
  canMakeWithout: string;
  modifications: string;
  nutritionApprox: string;
  protein: string;
  carbs: string;
  fat: string;
  nutritionEstimateNote: string;
  listening: string;
  allergens: Record<string, string>;
  dietary: Record<string, string>;
  // Answer templates ({name} {price} {category} {list} {items} {term}
  // {count} {wanted} {categories} {removable} {mods})
  noApprovedAnswer: string;
  namedOnMenu: string;
  namedContains: string;
  namedMayContain: string;
  namedNotListed: string;
  allergenList: string;
  noAllergensForItem: string;
  mayContainList: string;
  ingredientsList: string;
  containsListAnswer: string;
  containsNoneAnswer: string;
  helpAnswer: string;
  noMatchAnswer: string;
  optionsAnswerOne: string;
  optionsAnswerMany: string;
  wantedWithout: string; // {list}
  wantedNoCaffeine: string;
  wantedInCategory: string; // {category}
  nutritionNotApproved: string; // {name}
  nutritionNoneApproved: string;
  nutritionListIntro: string;
  lowestCalorieIntro: string;
  highProteinIntro: string;
  modificationYes: string; // {name} {term}
  modificationNo: string;
  modificationNotIngredient: string;
  modificationList: string; // {name} {removable} {mods}
  modificationNone: string; // {name}
  modificationGeneral: string; // {term} {items}
  modificationGeneralNone: string; // {term}
}

const EN: AskStrings = {
  greeting: 'Ask about our menu',
  subtitleCustomer: 'Ask about allergens, dietary options or a dish — answers come from our approved menu.',
  subtitleStaff: 'Answer customer menu questions from approved items only, or share the QR below.',
  yourQuestion: 'Your question',
  customerQuestion: 'Customer question',
  placeholder: "e.g. What's gluten-free and vegan?",
  ask: 'Ask',
  clear: 'Clear',
  tryLabel: 'Try:',
  examples: ["What's gluten-free?", 'Any vegan options?', 'What has no caffeine?', 'Kids options?', 'Lowest calorie options?', 'Can you make the Chicken Wrap without mayo?'],
  refresh: 'Refresh',
  menuFromLink: 'Menu loaded from this link.',
  menuFromDevice: 'Menu loaded from this device.',
  subtitleCustomerSigned:
    'Ask about allergens, dietary options or a dish — answers come from the signed menu in this link. Check the code below matches the café’s printed card.',
  subtitleCustomerUnverified:
    'Ask about allergens, dietary options or a dish — answers come from the menu in this link, which is not verified. Confirm allergens with staff.',
  menuSignedLine: 'Signed menu from {venue}, generated {date}.',
  menuUnverifiedLine: 'Menu supplied by this link — not verified. Confirm allergens with staff before ordering.',
  fingerprintHint: 'Menu code {fingerprint} — check this code matches the café’s printed card. If it differs, do not trust this menu; ask staff.',
  menuFailedTitle: 'This menu link failed verification',
  menuFailedBody:
    'The menu in this link does not match its signature, so it may have been changed. We will not answer allergen questions from it — please ask staff for allergen information.',
  menuStaleLine: 'This menu was generated on {date}, over 30 days ago — recipes may have changed. Confirm allergens with staff.',
  venueMenuHeading: '{venue} menu',
  generatedOnLine: 'Generated {date}',
  menuHeading: 'Menu',
  itemsCount: '{shown} of {total} items',
  warningShort: 'Never guarantee safe — check with kitchen for severe allergy',
  warningSubCustomer: 'Tell our team about any allergy before ordering — recipes and cross-contact can change.',
  warningSubStaff: 'Answers are a guide from approved menu data, not a safety guarantee.',
  warning:
    'Allergy warning: this is based on the menu information the café has ' +
    'approved and cannot guarantee any item is safe for you. Recipes and ' +
    'cross-contact can change, so if you have a severe allergy please check ' +
    'with the kitchen or staff before ordering.',
  filters: {
    'gluten-free': 'Gluten-free', 'dairy-free': 'Dairy-free', 'nut-free': 'Nut-free',
    vegan: 'Vegan', vegetarian: 'Vegetarian', kids: 'Kids', 'no-caffeine': 'No caffeine',
  },
  matchingItems: 'Matching items',
  approvedMenu: 'Approved menu',
  approvedCount: '{shown} of {total} approved',
  noApprovedCustomer: 'No approved menu items to show yet — please ask our team what is available today.',
  noApprovedStaff: 'No approved menu items yet. Add menu items and approve them for customers, then tap Refresh — unapproved items are never shown here.',
  noMatchCard: 'No approved items match. Try removing a filter or asking a different question — and check with the kitchen for severe allergy.',
  ingredients: 'Ingredients',
  contains: 'Contains',
  mayContain: 'May contain',
  noAllergensListed: 'No allergens listed',
  canMakeWithout: 'Can make without',
  modifications: 'Modifications',
  nutritionApprox: 'Approx. nutrition',
  protein: 'protein',
  carbs: 'carbs',
  fat: 'fat',
  nutritionEstimateNote: 'Estimate only — ask staff if you need exact values.',
  listening: 'Listening… ask your question, then pause.',
  allergens: {
    gluten: 'Gluten', dairy: 'Dairy', egg: 'Egg', peanut: 'Peanut',
    'tree-nut': 'Tree nuts', soy: 'Soy', sesame: 'Sesame', fish: 'Fish',
    shellfish: 'Shellfish', mustard: 'Mustard', celery: 'Celery',
    lupin: 'Lupin', sulphites: 'Sulphites',
  },
  dietary: {
    vegan: 'Vegan', vegetarian: 'Vegetarian', 'gluten-free': 'Gluten-free', 'dairy-free': 'Dairy-free', 'nut-free': 'Nut-free',
    spicy: 'Spicy', caffeine: 'Contains caffeine', kids: 'Kids',
  },
  noApprovedAnswer: 'There are no approved menu items to show yet — please ask the staff what is available today.',
  namedOnMenu: '{name}{price} is on the menu ({category}).',
  namedContains: 'Yes — {name} contains {list} according to the approved menu.',
  namedMayContain: '{name} may contain {list} according to the approved menu.',
  namedNotListed: '{list} is not listed for {name} on the approved menu.',
  allergenList: 'It contains: {list}.',
  noAllergensForItem: 'No allergens are listed for it on the approved menu.',
  mayContainList: ' It may contain: {list}.',
  ingredientsList: ' Ingredients: {list}.',
  containsListAnswer: 'These approved items list {list}: {items}.',
  containsNoneAnswer: 'No approved menu item lists {list} as an allergen, but please still check with the staff.',
  helpAnswer:
    'I can help with the approved menu — try asking for vegan, vegetarian, ' +
    'gluten-free, dairy-free or nut-free options, a category ' +
    '({categories}), nutrition/calories, what can be made without an ' +
    'ingredient, or about a specific item by name.',
  noMatchAnswer: 'I could not find an approved menu item{wanted}. Please ask the staff — they may be able to adapt something for you.',
  optionsAnswerOne: 'Here is 1 approved option{wanted}: {items}.',
  optionsAnswerMany: 'Here are {count} approved options{wanted}: {items}.',
  wantedWithout: 'without {list} listed',
  wantedNoCaffeine: 'with no caffeine listed',
  wantedInCategory: 'in {category}',
  nutritionNotApproved: 'Nutrition for {name} has not been owner-approved for customers yet, so we cannot show it — please ask the staff.',
  nutritionNoneApproved: 'No approved menu item has owner-approved nutrition information yet — please ask the staff.',
  nutritionListIntro: 'Approved items with owner-approved nutrition (estimates):',
  lowestCalorieIntro: 'Lowest-calorie approved options with owner-approved nutrition (estimates):',
  highProteinIntro: 'Highest-protein approved options with owner-approved nutrition (estimates):',
  modificationYes:
    'Yes — staff can usually make {name} without {term}; the owner has listed ' +
    'it as removable. Tell staff when you order. Cross-contact can still ' +
    'happen, so removing it does not guarantee the item is allergen-free.',
  modificationNo:
    '{term} is listed in {name} and is not listed as removable, so do not ' +
    'assume it can be left out — please ask the kitchen before ordering.',
  modificationNotIngredient:
    '{term} is not listed as an ingredient in {name} on the approved menu, ' +
    'but recipes and cross-contact can change — please check with staff.',
  modificationList: '{name} — can make without: {removable}. Modifications: {mods}. Tell staff when you order.',
  modificationNone: 'No removable ingredients or modifications are listed for {name} — please ask the staff what they can adapt.',
  modificationGeneral: 'These approved items can usually be made without {term}: {items}. Tell staff when you order; cross-contact can still happen.',
  modificationGeneralNone: 'No approved item is listed as able to be made without {term} — please ask the staff what they can adapt.',
};

const MI: AskStrings = {
  greeting: 'Pātai mō tā mātou tahua kai',
  subtitleCustomer: 'Pātai mō ngā pāwera, ngā kōwhiringa kai, tētahi kai rānei — nō tā mātou tahua kua whakaaetia ngā whakautu.',
  subtitleStaff: 'Whakautua ngā pātai a ngā kiritaki mai i ngā kai kua whakaaetia anake, tohatoha rānei i te QR i raro.',
  yourQuestion: 'Tō pātai',
  customerQuestion: 'Pātai a te kiritaki',
  placeholder: 'hei tauira: He aha ngā kai kore gluten, kore hua kararehe hoki?',
  ask: 'Pātai',
  clear: 'Ūkui',
  tryLabel: 'Whakamātau:',
  examples: ['He aha ngā kai kore gluten?', 'He kai kore hua kararehe?', 'He aha ngā kai kore caffeine?', 'He kai mō ngā tamariki?'],
  refresh: 'Whakahou',
  menuFromLink: 'Kua utaina te tahua mai i tēnei hononga.',
  menuFromDevice: 'Kua utaina te tahua mai i tēnei pūrere.',
  subtitleCustomerSigned:
    'Pātai mō ngā pāwera, ngā kōwhiringa kai, tētahi kai rānei — nō te tahua kua hainatia i tēnei hononga ngā whakautu. Tirohia mēnā e ōrite ana te waehere i raro ki te kāri ā-pepa a te wharekai.',
  subtitleCustomerUnverified:
    'Pātai mō ngā pāwera, ngā kōwhiringa kai, tētahi kai rānei — nō te tahua i tēnei hononga ngā whakautu, ā, kāore i manatokona. Whakaūngia ngā pāwera ki ngā kaimahi.',
  menuSignedLine: 'Tahua kua hainatia nō {venue}, i hangaia {date}.',
  menuUnverifiedLine: 'He tahua i tukuna mai e tēnei hononga — kāore i manatokona. Whakaūngia ngā pāwera ki ngā kaimahi i mua i te ota.',
  fingerprintHint: 'Waehere tahua {fingerprint} — tirohia mēnā e ōrite ana tēnei waehere ki te kāri ā-pepa a te wharekai. Mēnā he rerekē, kaua e whakawhirinaki ki tēnei tahua; pātai ki ngā kaimahi.',
  menuFailedTitle: 'I rahua te manatoko o tēnei hononga tahua',
  menuFailedBody:
    'Kāore te tahua i tēnei hononga e ōrite ki tōna hainatanga, nō reira tērā pea kua hurihia. E kore mātou e whakautu pātai pāwera mai i a ia — pātai ki ngā kaimahi mō ngā kōrero pāwera.',
  menuStaleLine: 'I hangaia tēnei tahua i te {date}, neke atu i te 30 rā ki muri — kua huri pea ngā tohutao. Whakaūngia ngā pāwera ki ngā kaimahi.',
  venueMenuHeading: 'Te tahua a {venue}',
  generatedOnLine: 'I hangaia {date}',
  menuHeading: 'Tahua kai',
  itemsCount: '{shown} o ngā kai {total}',
  warningShort: 'Kaua e kī he haumaru — kōrero ki te kīhini mō te pāwera kino',
  warningSubCustomer: 'Kōrero ki tā mātou rōpū mō tētahi pāwera i mua i te ota — ka huri pea ngā tohutao me te pānga whakawhiti.',
  warningSubStaff: 'He ārahi noa ngā whakautu mai i ngā raraunga tahua kua whakaaetia, ehara i te taurangi haumaru.',
  warning:
    'Whakatūpato pāwera: i ahu mai tēnei i ngā kōrero tahua kua whakaaetia e ' +
    'te wharekai, ā, kāore e taea te taurangi he haumaru tētahi kai mōu. Ka ' +
    'huri pea ngā tohutao me te pānga whakawhiti, nō reira mēnā he pāwera ' +
    'kino tōu, kōrero ki te kīhini, ki ngā kaimahi rānei i mua i te ota.',
  filters: {
    'gluten-free': 'Kore gluten', 'dairy-free': 'Kore miraka', 'nut-free': 'Kore nati',
    vegan: 'Kore hua kararehe', vegetarian: 'Kore mīti', kids: 'Mō ngā tamariki', 'no-caffeine': 'Kore caffeine',
  },
  matchingItems: 'Ngā kai e hāngai ana',
  approvedMenu: 'Tahua kua whakaaetia',
  approvedCount: '{shown} o ngā {total} kua whakaaetia',
  noApprovedCustomer: 'Kāore anō he kai kua whakaaetia hei whakaatu — pātai ki tā mātou rōpū he aha ngā kai o tēnei rā.',
  noApprovedStaff: 'Kāore anō he kai kua whakaaetia. Tāpirihia ngā kai, whakaaetia mō ngā kiritaki, kātahi pēhia Whakahou.',
  noMatchCard: 'Kāore he kai kua whakaaetia e hāngai ana. Whakamātau ki te tango tātari, ki te pātai anō rānei — ā, kōrero ki te kīhini mō te pāwera kino.',
  ingredients: 'Ngā whakauru',
  contains: 'Kei roto',
  mayContain: 'Tērā pea kei roto',
  noAllergensListed: 'Kāore he pāwera kua rārangitia',
  canMakeWithout: 'Ka taea te hanga kore',
  modifications: 'Ngā whakarerekētanga',
  nutritionApprox: 'Taiora tata',
  protein: 'pūmua',
  carbs: 'warowaihā',
  fat: 'ngako',
  nutritionEstimateNote: 'He whakatau tata anake — pātai ki ngā kaimahi mō ngā uara tūturu.',
  listening: 'E whakarongo ana… pātai, kātahi tatari.',
  allergens: {
    gluten: 'gluten', dairy: 'miraka', egg: 'hēki', peanut: 'pīnati',
    'tree-nut': 'nati rākau', soy: 'soy', sesame: 'sesame', fish: 'ika',
    shellfish: 'mātaitai', mustard: 'mustard', celery: 'celery',
    lupin: 'lupin', sulphites: 'sulphites',
  },
  dietary: {
    vegan: 'kore hua kararehe', vegetarian: 'kore mīti', 'gluten-free': 'kore gluten', 'dairy-free': 'kore miraka', 'nut-free': 'kore nati',
    spicy: 'kikini', caffeine: 'kei roto te caffeine', kids: 'mō ngā tamariki',
  },
  noApprovedAnswer: 'Kāore anō he kai kua whakaaetia hei whakaatu — pātai ki ngā kaimahi he aha ngā kai o tēnei rā.',
  namedOnMenu: 'Kei te tahua a {name}{price} ({category}).',
  namedContains: 'Āe — kei roto i a {name} te {list}, e ai ki te tahua kua whakaaetia.',
  namedMayContain: 'Tērā pea kei roto i a {name} te {list}, e ai ki te tahua kua whakaaetia.',
  namedNotListed: 'Kāore te {list} i rārangitia mō {name} i te tahua kua whakaaetia.',
  allergenList: 'Kei roto: {list}.',
  noAllergensForItem: 'Kāore he pāwera i rārangitia mōna i te tahua kua whakaaetia.',
  mayContainList: ' Tērā pea kei roto: {list}.',
  ingredientsList: ' Ngā whakauru: {list}.',
  containsListAnswer: 'E rārangi ana ēnei kai kua whakaaetia i te {list}: {items}.',
  containsNoneAnswer: 'Kāore he kai kua whakaaetia e rārangi ana i te {list} hei pāwera, engari kōrero tonu ki ngā kaimahi.',
  helpAnswer:
    'Ka taea e au te āwhina mō te tahua kua whakaaetia — pātai mō ngā kai kore ' +
    'hua kararehe, kore mīti, kore gluten, kore miraka, ' +
    'kore nati rānei, mō tētahi wāhanga ({categories}), mō te taiora/kaora, mō ' +
    'ngā kai ka taea te hanga kore tētahi whakauru, mō tētahi kai ā-ingoa rānei.',
  noMatchAnswer: 'Kāore i kitea he kai kua whakaaetia{wanted}. Pātai ki ngā kaimahi — tērā pea ka taea e rātou te whakarerekē tētahi kai mōu.',
  optionsAnswerOne: 'Anei 1 kōwhiringa kua whakaaetia{wanted}: {items}.',
  optionsAnswerMany: 'Anei ngā kōwhiringa {count} kua whakaaetia{wanted}: {items}.',
  wantedWithout: 'kāore te {list} i rārangitia',
  wantedNoCaffeine: 'kāore te caffeine i rārangitia',
  wantedInCategory: 'i {category}',
  nutritionNotApproved: 'Kāore anō te rangatira i whakaae ki te taiora mō {name} mō ngā kiritaki, nō reira kāore e taea te whakaatu — pātai ki ngā kaimahi.',
  nutritionNoneApproved: 'Kāore he kai kua whakaaetia me te taiora kua whakaaetia e te rangatira — pātai ki ngā kaimahi.',
  nutritionListIntro: 'Ngā kai kua whakaaetia me te taiora kua whakaaetia e te rangatira (whakatau tata):',
  lowestCalorieIntro: 'Ngā kai iti rawa te kaora me te taiora kua whakaaetia e te rangatira (whakatau tata):',
  highProteinIntro: 'Ngā kai nui rawa te pūmua me te taiora kua whakaaetia e te rangatira (whakatau tata):',
  modificationYes:
    'Āe — ka taea e ngā kaimahi te hanga {name} kore {term}; kua rārangitia e ' +
    'te rangatira hei whakauru ka taea te tango. Kōrero ki ngā kaimahi i tō ' +
    'ota. Ka pānga whakawhiti tonu pea, nō reira ehara te tango i te taurangi ' +
    'kāore he pāwera.',
  modificationNo:
    'Kei roto te {term} i a {name}, ā, kāore i rārangitia hei whakauru ka ' +
    'taea te tango, nō reira kaua e whakaaro ka taea te waiho — pātai ki te ' +
    'kīhini i mua i te ota.',
  modificationNotIngredient:
    'Kāore te {term} i rārangitia hei whakauru mō {name} i te tahua kua ' +
    'whakaaetia, engari ka huri pea ngā tohutao me te pānga whakawhiti — ' +
    'kōrero ki ngā kaimahi.',
  modificationList: '{name} — ka taea te hanga kore: {removable}. Ngā whakarerekētanga: {mods}. Kōrero ki ngā kaimahi i tō ota.',
  modificationNone: 'Kāore he whakauru ka taea te tango, he whakarerekētanga rānei i rārangitia mō {name} — pātai ki ngā kaimahi.',
  modificationGeneral: 'Ka taea ēnei kai kua whakaaetia te hanga kore {term}: {items}. Kōrero ki ngā kaimahi i tō ota; ka pānga whakawhiti tonu pea.',
  modificationGeneralNone: 'Kāore he kai kua whakaaetia i rārangitia ka taea te hanga kore {term} — pātai ki ngā kaimahi.',
};

const ES: AskStrings = {
  greeting: 'Pregunta por nuestro menú',
  subtitleCustomer: 'Pregunta por alérgenos, opciones dietéticas o un plato — las respuestas vienen de nuestro menú aprobado.',
  subtitleStaff: 'Responde preguntas de clientes solo con platos aprobados, o comparte el QR de abajo.',
  yourQuestion: 'Tu pregunta',
  customerQuestion: 'Pregunta del cliente',
  placeholder: 'ej. ¿Qué hay sin gluten y vegano?',
  ask: 'Preguntar',
  clear: 'Borrar',
  tryLabel: 'Prueba:',
  examples: ['¿Qué hay sin gluten?', '¿Opciones veganas?', '¿Qué hay sin cafeína?', '¿Opciones para niños?'],
  refresh: 'Actualizar',
  menuFromLink: 'Menú cargado desde este enlace.',
  menuFromDevice: 'Menú cargado desde este dispositivo.',
  subtitleCustomerSigned:
    'Pregunta por alérgenos, opciones dietéticas o un plato — las respuestas vienen del menú firmado de este enlace. Comprueba que el código de abajo coincide con la tarjeta impresa de la cafetería.',
  subtitleCustomerUnverified:
    'Pregunta por alérgenos, opciones dietéticas o un plato — las respuestas vienen del menú de este enlace, que no está verificado. Confirma los alérgenos con el personal.',
  menuSignedLine: 'Menú firmado de {venue}, generado el {date}.',
  menuUnverifiedLine: 'Menú suministrado por este enlace — no verificado. Confirma los alérgenos con el personal antes de pedir.',
  fingerprintHint: 'Código del menú {fingerprint} — comprueba que este código coincide con la tarjeta impresa de la cafetería. Si es distinto, no confíes en este menú; pregunta al personal.',
  menuFailedTitle: 'Este enlace de menú no pasó la verificación',
  menuFailedBody:
    'El menú de este enlace no coincide con su firma, así que puede haber sido modificado. No responderemos preguntas sobre alérgenos desde él — pregunta al personal por la información de alérgenos.',
  menuStaleLine: 'Este menú se generó el {date}, hace más de 30 días — las recetas pueden haber cambiado. Confirma los alérgenos con el personal.',
  venueMenuHeading: 'Menú de {venue}',
  generatedOnLine: 'Generado el {date}',
  menuHeading: 'Menú',
  itemsCount: '{shown} de {total} platos',
  warningShort: 'Nunca garantices que es seguro — consulta con la cocina si hay alergia grave',
  warningSubCustomer: 'Avisa a nuestro equipo de cualquier alergia antes de pedir — las recetas y el contacto cruzado pueden cambiar.',
  warningSubStaff: 'Las respuestas son una guía del menú aprobado, no una garantía de seguridad.',
  warning:
    'Aviso de alergia: esto se basa en la información del menú aprobada por ' +
    'la cafetería y no puede garantizar que ningún plato sea seguro para ti. ' +
    'Las recetas y el contacto cruzado pueden cambiar, así que si tienes una ' +
    'alergia grave consulta con la cocina o el personal antes de pedir.',
  filters: {
    'gluten-free': 'Sin gluten', 'dairy-free': 'Sin lácteos', 'nut-free': 'Sin frutos secos',
    vegan: 'Vegano', vegetarian: 'Vegetariano', kids: 'Niños', 'no-caffeine': 'Sin cafeína',
  },
  matchingItems: 'Platos que coinciden',
  approvedMenu: 'Menú aprobado',
  approvedCount: '{shown} de {total} aprobados',
  noApprovedCustomer: 'Aún no hay platos aprobados para mostrar — pregunta a nuestro equipo qué hay hoy.',
  noApprovedStaff: 'Aún no hay platos aprobados. Añade platos y apruébalos para clientes, luego pulsa Actualizar.',
  noMatchCard: 'Ningún plato aprobado coincide. Quita un filtro o haz otra pregunta — y consulta con la cocina si hay alergia grave.',
  ingredients: 'Ingredientes',
  contains: 'Contiene',
  mayContain: 'Puede contener',
  noAllergensListed: 'Sin alérgenos indicados',
  canMakeWithout: 'Se puede hacer sin',
  modifications: 'Modificaciones',
  nutritionApprox: 'Nutrición aprox.',
  protein: 'proteína',
  carbs: 'carbohidratos',
  fat: 'grasa',
  nutritionEstimateNote: 'Solo una estimación — pregunta al personal si necesitas valores exactos.',
  listening: 'Escuchando… haz tu pregunta y pausa.',
  allergens: {
    gluten: 'gluten', dairy: 'lácteos', egg: 'huevo', peanut: 'maní',
    'tree-nut': 'frutos secos', soy: 'soya', sesame: 'sésamo', fish: 'pescado',
    shellfish: 'mariscos', mustard: 'mostaza', celery: 'apio',
    lupin: 'altramuz', sulphites: 'sulfitos',
  },
  dietary: {
    vegan: 'vegano', vegetarian: 'vegetariano', 'gluten-free': 'sin gluten', 'dairy-free': 'sin lácteos', 'nut-free': 'sin frutos secos',
    spicy: 'picante', caffeine: 'contiene cafeína', kids: 'para niños',
  },
  noApprovedAnswer: 'Aún no hay platos aprobados para mostrar — pregunta al personal qué hay hoy.',
  namedOnMenu: '{name}{price} está en el menú ({category}).',
  namedContains: 'Sí — {name} contiene {list} según el menú aprobado.',
  namedMayContain: '{name} puede contener {list} según el menú aprobado.',
  namedNotListed: '{list} no está indicado para {name} en el menú aprobado.',
  allergenList: 'Contiene: {list}.',
  noAllergensForItem: 'No hay alérgenos indicados para este plato en el menú aprobado.',
  mayContainList: ' Puede contener: {list}.',
  ingredientsList: ' Ingredientes: {list}.',
  containsListAnswer: 'Estos platos aprobados indican {list}: {items}.',
  containsNoneAnswer: 'Ningún plato aprobado indica {list} como alérgeno, pero consulta igualmente con el personal.',
  helpAnswer:
    'Puedo ayudar con el menú aprobado — pregunta por opciones veganas, ' +
    'vegetarianas, sin gluten, sin lácteos o sin frutos secos, ' +
    'una categoría ({categories}), nutrición/calorías, qué se puede hacer ' +
    'sin un ingrediente, o un plato por su nombre.',
  noMatchAnswer: 'No encontré un plato aprobado{wanted}. Pregunta al personal — quizá puedan adaptar algo para ti.',
  optionsAnswerOne: 'Aquí hay 1 opción aprobada{wanted}: {items}.',
  optionsAnswerMany: 'Aquí hay {count} opciones aprobadas{wanted}: {items}.',
  wantedWithout: 'sin {list} indicado',
  wantedNoCaffeine: 'sin cafeína indicada',
  wantedInCategory: 'en {category}',
  nutritionNotApproved: 'La nutrición de {name} aún no está aprobada por el dueño para clientes, así que no podemos mostrarla — pregunta al personal.',
  nutritionNoneApproved: 'Ningún plato aprobado tiene nutrición aprobada por el dueño todavía — pregunta al personal.',
  nutritionListIntro: 'Platos aprobados con nutrición aprobada por el dueño (estimaciones):',
  lowestCalorieIntro: 'Opciones aprobadas con menos calorías y nutrición aprobada por el dueño (estimaciones):',
  highProteinIntro: 'Opciones aprobadas con más proteína y nutrición aprobada por el dueño (estimaciones):',
  modificationYes:
    'Sí — el personal normalmente puede hacer {name} sin {term}; el dueño ' +
    'lo indicó como retirable. Avísales al pedir. El contacto cruzado puede ' +
    'ocurrir igual, así que quitarlo no garantiza que sea sin alérgenos.',
  modificationNo:
    '{term} está indicado en {name} y no está indicado como retirable, así ' +
    'que no asumas que se puede quitar — pregunta a la cocina antes de pedir.',
  modificationNotIngredient:
    '{term} no está indicado como ingrediente de {name} en el menú aprobado, ' +
    'pero las recetas y el contacto cruzado pueden cambiar — consulta con el personal.',
  modificationList: '{name} — se puede hacer sin: {removable}. Modificaciones: {mods}. Avísale al personal al pedir.',
  modificationNone: 'No hay ingredientes retirables ni modificaciones indicados para {name} — pregunta al personal qué pueden adaptar.',
  modificationGeneral: 'Estos platos aprobados normalmente se pueden hacer sin {term}: {items}. Avísale al personal al pedir; el contacto cruzado puede ocurrir igual.',
  modificationGeneralNone: 'Ningún plato aprobado está indicado como posible sin {term} — pregunta al personal qué pueden adaptar.',
};

const HI: AskStrings = {
  greeting: 'हमारे मेनू के बारे में पूछें',
  subtitleCustomer: 'एलर्जी, आहार विकल्पों या किसी डिश के बारे में पूछें — जवाब हमारे स्वीकृत मेनू से आते हैं।',
  subtitleStaff: 'केवल स्वीकृत आइटम से ग्राहकों के सवालों का जवाब दें, या नीचे QR साझा करें।',
  yourQuestion: 'आपका सवाल',
  customerQuestion: 'ग्राहक का सवाल',
  placeholder: 'जैसे: ग्लूटेन-मुक्त और वीगन क्या है?',
  ask: 'पूछें',
  clear: 'साफ़ करें',
  tryLabel: 'आज़माएँ:',
  examples: ['ग्लूटेन-मुक्त क्या है?', 'वीगन विकल्प क्या हैं?', 'बिना कैफीन क्या है?', 'बच्चों के लिए विकल्प?'],
  refresh: 'रिफ्रेश',
  menuFromLink: 'मेनू इस लिंक से लोड हुआ।',
  menuFromDevice: 'मेनू इस डिवाइस से लोड हुआ।',
  subtitleCustomerSigned:
    'एलर्जी, आहार विकल्पों या किसी डिश के बारे में पूछें — जवाब इस लिंक के हस्ताक्षरित मेनू से आते हैं। नीचे दिया कोड कैफ़े के छपे कार्ड से मिलता है या नहीं, यह जाँचें।',
  subtitleCustomerUnverified:
    'एलर्जी, आहार विकल्पों या किसी डिश के बारे में पूछें — जवाब इस लिंक के मेनू से आते हैं, जो सत्यापित नहीं है। एलर्जन स्टाफ़ से पुष्टि करें।',
  menuSignedLine: '{venue} का हस्ताक्षरित मेनू, {date} को बनाया गया।',
  menuUnverifiedLine: 'यह मेनू इस लिंक से मिला है — सत्यापित नहीं है। ऑर्डर से पहले एलर्जन स्टाफ़ से पुष्टि करें।',
  fingerprintHint: 'मेनू कोड {fingerprint} — जाँचें कि यह कोड कैफ़े के छपे कार्ड से मिलता है। अगर अलग है, तो इस मेनू पर भरोसा न करें; स्टाफ़ से पूछें।',
  menuFailedTitle: 'यह मेनू लिंक सत्यापन में विफल रहा',
  menuFailedBody:
    'इस लिंक का मेनू अपने हस्ताक्षर से मेल नहीं खाता, इसलिए इसे बदला गया हो सकता है। हम इससे एलर्जी के सवालों का जवाब नहीं देंगे — कृपया एलर्जन जानकारी स्टाफ़ से पूछें।',
  menuStaleLine: 'यह मेनू {date} को बनाया गया था, 30 दिन से अधिक पहले — रेसिपी बदल सकती हैं। एलर्जन स्टाफ़ से पुष्टि करें।',
  venueMenuHeading: '{venue} का मेनू',
  generatedOnLine: '{date} को बनाया गया',
  menuHeading: 'मेनू',
  itemsCount: '{total} में से {shown} आइटम',
  warningShort: 'सुरक्षित होने की गारंटी कभी न दें — गंभीर एलर्जी हो तो किचन से पूछें',
  warningSubCustomer: 'ऑर्डर से पहले अपनी एलर्जी हमारी टीम को बताएँ — रेसिपी और क्रॉस-कॉन्टैक्ट बदल सकते हैं।',
  warningSubStaff: 'जवाब स्वीकृत मेनू डेटा से मार्गदर्शन हैं, सुरक्षा की गारंटी नहीं।',
  warning:
    'एलर्जी चेतावनी: यह कैफ़े द्वारा स्वीकृत मेनू जानकारी पर आधारित है और ' +
    'किसी भी आइटम के आपके लिए सुरक्षित होने की गारंटी नहीं दे सकता। रेसिपी ' +
    'और क्रॉस-कॉन्टैक्ट बदल सकते हैं, इसलिए गंभीर एलर्जी हो तो ऑर्डर से ' +
    'पहले किचन या स्टाफ़ से पूछें।',
  filters: {
    'gluten-free': 'ग्लूटेन-मुक्त', 'dairy-free': 'डेयरी-मुक्त', 'nut-free': 'नट-मुक्त',
    vegan: 'वीगन', vegetarian: 'शाकाहारी', kids: 'बच्चों के लिए', 'no-caffeine': 'बिना कैफीन',
  },
  matchingItems: 'मिलते-जुलते आइटम',
  approvedMenu: 'स्वीकृत मेनू',
  approvedCount: '{total} स्वीकृत में से {shown}',
  noApprovedCustomer: 'अभी दिखाने के लिए कोई स्वीकृत आइटम नहीं है — कृपया हमारी टीम से पूछें आज क्या उपलब्ध है।',
  noApprovedStaff: 'अभी कोई स्वीकृत आइटम नहीं है। आइटम जोड़ें और ग्राहकों के लिए स्वीकृत करें, फिर रिफ्रेश दबाएँ।',
  noMatchCard: 'कोई स्वीकृत आइटम मेल नहीं खाता। फ़िल्टर हटाएँ या दूसरा सवाल पूछें — और गंभीर एलर्जी हो तो किचन से पूछें।',
  ingredients: 'सामग्री',
  contains: 'इसमें है',
  mayContain: 'इसमें हो सकता है',
  noAllergensListed: 'कोई एलर्जन सूचीबद्ध नहीं',
  canMakeWithout: 'बिना बना सकते हैं',
  modifications: 'बदलाव',
  nutritionApprox: 'अनुमानित पोषण',
  protein: 'प्रोटीन',
  carbs: 'कार्ब्स',
  fat: 'वसा',
  nutritionEstimateNote: 'केवल अनुमान है — सटीक मान चाहिए तो स्टाफ़ से पूछें।',
  listening: 'सुन रहे हैं… अपना सवाल पूछें, फिर रुकें।',
  allergens: {
    gluten: 'ग्लूटेन', dairy: 'डेयरी', egg: 'अंडा', peanut: 'मूंगफली',
    'tree-nut': 'ट्री नट्स', soy: 'सोया', sesame: 'तिल', fish: 'मछली',
    shellfish: 'शेलफिश', mustard: 'सरसों', celery: 'सेलेरी',
    lupin: 'ल्यूपिन', sulphites: 'सल्फाइट्स',
  },
  dietary: {
    vegan: 'वीगन', vegetarian: 'शाकाहारी', 'gluten-free': 'ग्लूटेन-मुक्त', 'dairy-free': 'डेयरी-मुक्त', 'nut-free': 'नट-मुक्त',
    spicy: 'मसालेदार', caffeine: 'कैफीन है', kids: 'बच्चों के लिए',
  },
  noApprovedAnswer: 'अभी दिखाने के लिए कोई स्वीकृत आइटम नहीं है — कृपया स्टाफ़ से पूछें आज क्या उपलब्ध है।',
  namedOnMenu: '{name}{price} मेनू में है ({category})।',
  namedContains: 'हाँ — स्वीकृत मेनू के अनुसार {name} में {list} है।',
  namedMayContain: 'स्वीकृत मेनू के अनुसार {name} में {list} हो सकता है।',
  namedNotListed: 'स्वीकृत मेनू में {name} के लिए {list} सूचीबद्ध नहीं है।',
  allergenList: 'इसमें है: {list}।',
  noAllergensForItem: 'स्वीकृत मेनू में इसके लिए कोई एलर्जन सूचीबद्ध नहीं है।',
  mayContainList: ' इसमें हो सकता है: {list}।',
  ingredientsList: ' सामग्री: {list}।',
  containsListAnswer: 'ये स्वीकृत आइटम {list} सूचीबद्ध करते हैं: {items}।',
  containsNoneAnswer: 'कोई स्वीकृत आइटम {list} को एलर्जन के रूप में सूचीबद्ध नहीं करता, फिर भी स्टाफ़ से पूछें।',
  helpAnswer:
    'मैं स्वीकृत मेनू में मदद कर सकता हूँ — वीगन, शाकाहारी, ' +
    'ग्लूटेन-मुक्त, डेयरी-मुक्त या नट-मुक्त विकल्प, कोई श्रेणी ({categories}), ' +
    'पोषण/कैलोरी, बिना किसी सामग्री के क्या बन सकता है, या नाम से किसी आइटम के बारे में पूछें।',
  noMatchAnswer: 'मुझे कोई स्वीकृत आइटम नहीं मिला{wanted}। कृपया स्टाफ़ से पूछें — शायद वे आपके लिए कुछ बदल सकें।',
  optionsAnswerOne: 'यहाँ 1 स्वीकृत विकल्प है{wanted}: {items}।',
  optionsAnswerMany: 'यहाँ {count} स्वीकृत विकल्प हैं{wanted}: {items}।',
  wantedWithout: 'बिना {list} सूचीबद्ध',
  wantedNoCaffeine: 'बिना कैफीन सूचीबद्ध',
  wantedInCategory: '{category} में',
  nutritionNotApproved: '{name} का पोषण अभी मालिक द्वारा ग्राहकों के लिए स्वीकृत नहीं है, इसलिए हम इसे नहीं दिखा सकते — कृपया स्टाफ़ से पूछें।',
  nutritionNoneApproved: 'अभी किसी स्वीकृत आइटम का पोषण मालिक द्वारा स्वीकृत नहीं है — कृपया स्टाफ़ से पूछें।',
  nutritionListIntro: 'मालिक-स्वीकृत पोषण वाले स्वीकृत आइटम (अनुमान):',
  lowestCalorieIntro: 'सबसे कम कैलोरी वाले स्वीकृत विकल्प, मालिक-स्वीकृत पोषण के साथ (अनुमान):',
  highProteinIntro: 'सबसे ज़्यादा प्रोटीन वाले स्वीकृत विकल्प, मालिक-स्वीकृत पोषण के साथ (अनुमान):',
  modificationYes:
    'हाँ — स्टाफ़ आमतौर पर {name} बिना {term} के बना सकते हैं; मालिक ने इसे ' +
    'हटाने योग्य सूचीबद्ध किया है। ऑर्डर करते समय स्टाफ़ को बताएँ। ' +
    'क्रॉस-कॉन्टैक्ट फिर भी हो सकता है, इसलिए हटाने से एलर्जन-मुक्त होने की गारंटी नहीं मिलती।',
  modificationNo:
    '{term} {name} में सूचीबद्ध है और हटाने योग्य सूचीबद्ध नहीं है, इसलिए ' +
    'यह न मानें कि इसे छोड़ा जा सकता है — ऑर्डर से पहले किचन से पूछें।',
  modificationNotIngredient:
    'स्वीकृत मेनू में {term} {name} की सामग्री के रूप में सूचीबद्ध नहीं है, ' +
    'लेकिन रेसिपी और क्रॉस-कॉन्टैक्ट बदल सकते हैं — कृपया स्टाफ़ से पूछें।',
  modificationList: '{name} — बिना बना सकते हैं: {removable}। बदलाव: {mods}। ऑर्डर करते समय स्टाफ़ को बताएँ।',
  modificationNone: '{name} के लिए कोई हटाने योग्य सामग्री या बदलाव सूचीबद्ध नहीं है — कृपया स्टाफ़ से पूछें वे क्या बदल सकते हैं।',
  modificationGeneral: 'ये स्वीकृत आइटम आमतौर पर बिना {term} के बन सकते हैं: {items}। ऑर्डर करते समय स्टाफ़ को बताएँ; क्रॉस-कॉन्टैक्ट फिर भी हो सकता है।',
  modificationGeneralNone: 'कोई स्वीकृत आइटम बिना {term} के बनने योग्य सूचीबद्ध नहीं है — कृपया स्टाफ़ से पूछें वे क्या बदल सकते हैं।',
};

const STRINGS: Record<AskLanguage, AskStrings> = { en: EN, mi: MI, es: ES, hi: HI };

export function getAskStrings(language: AskLanguage | undefined): AskStrings {
  return STRINGS[language ?? 'en'] ?? EN;
}

/**
 * Where the menu being answered from came from (audit H6).
 * - device: this café device's own approved menu (staff view / chat).
 * - verified: link menu whose device-key signature verified. Still not
 *   proof of venue — the fingerprint must match the printed card.
 * - unverified: legacy unsigned or unsigned-fallback link menu. Answers
 *   must not use "approved menu" trust language for it.
 */
export type MenuProvenance = 'device' | 'verified' | 'unverified';

/**
 * Phrase swaps that remove/replace "approved menu" trust language in the
 * answer templates for link menus, per language. Longest phrases first.
 * Staff-only strings are left alone (they describe this device's menu).
 */
const PROVENANCE_SWAPS: Record<
  AskLanguage,
  Record<'verified' | 'unverified', Array<[string, string]>>
> = {
  en: {
    verified: [
      ['our approved menu', 'the signed menu in this link'],
      ['the approved menu', 'the signed menu in this link'],
      ['approved menu items', 'items on the signed menu'],
      ['approved menu item', 'item on the signed menu'],
      ['Approved items', 'Signed-menu items'],
      ['approved items', 'signed-menu items'],
      ['approved item', 'signed-menu item'],
      ['approved options', 'signed-menu options'],
      ['approved option', 'signed-menu option'],
      ['approved menu', 'signed menu'],
      ['Approved menu', 'Signed menu'],
      ['{shown} of {total} approved', '{shown} of {total} items'],
      ['owner-approved nutrition', 'nutrition values in the signed menu'],
      ['has not been owner-approved for customers yet', 'is not included in the signed menu'],
      ['the café has approved', 'the café signed into this link'],
    ],
    unverified: [
      ['our approved menu', 'the menu in this link (not verified)'],
      ['the approved menu', 'the menu in this link (not verified)'],
      ['approved menu items', 'menu items in this link'],
      ['approved menu item', 'menu item in this link'],
      ['Approved items', 'Items in this link'],
      ['approved items', 'items in this link'],
      ['approved item', 'item in this link'],
      ['approved options', 'options in this link'],
      ['approved option', 'option in this link'],
      ['approved menu', 'menu in this link (not verified)'],
      ['Approved menu', 'Menu in this link (not verified)'],
      ['{shown} of {total} approved', '{shown} of {total} items'],
      ['owner-approved nutrition', 'nutrition values in this link'],
      ['has not been owner-approved for customers yet', 'is not included in this link'],
      ['the café has approved', 'this link provides'],
      ['No approved menu items to show yet', 'No menu items in this link'],
      ['There are no approved menu items to show yet', 'There are no menu items in this link'],
    ],
  },
  mi: {
    verified: [
      ['tā mātou tahua kua whakaaetia', 'te tahua kua hainatia i tēnei hononga'],
      ['te tahua kua whakaaetia', 'te tahua kua hainatia i tēnei hononga'],
      ['ngā kai kua whakaaetia', 'ngā kai o te tahua kua hainatia'],
      ['he kai kua whakaaetia', 'he kai o te tahua kua hainatia'],
      ['kai kua whakaaetia', 'kai o te tahua kua hainatia'],
      ['kōwhiringa kua whakaaetia', 'kōwhiringa o te tahua kua hainatia'],
      ['Tahua kua whakaaetia', 'Tahua kua hainatia'],
      ['{shown} o ngā {total} kua whakaaetia', '{shown} o ngā kai {total}'],
      ['taiora kua whakaaetia e te rangatira', 'taiora o te tahua kua hainatia'],
      ['Kāore anō te rangatira i whakaae ki te taiora mō', 'Kāore te taiora mō'],
      ['ngā kōrero tahua kua whakaaetia e te wharekai', 'ngā kōrero tahua kua hainatia e te wharekai ki tēnei hononga'],
    ],
    unverified: [
      ['tā mātou tahua kua whakaaetia', 'te tahua i tēnei hononga (kāore i manatokona)'],
      ['te tahua kua whakaaetia', 'te tahua i tēnei hononga (kāore i manatokona)'],
      ['ngā kai kua whakaaetia', 'ngā kai i tēnei hononga'],
      ['he kai kua whakaaetia', 'he kai i tēnei hononga'],
      ['kai kua whakaaetia', 'kai i tēnei hononga'],
      ['kōwhiringa kua whakaaetia', 'kōwhiringa i tēnei hononga'],
      ['Tahua kua whakaaetia', 'Tahua i tēnei hononga (kāore i manatokona)'],
      ['{shown} o ngā {total} kua whakaaetia', '{shown} o ngā kai {total}'],
      ['taiora kua whakaaetia e te rangatira', 'taiora i tēnei hononga'],
      ['Kāore anō te rangatira i whakaae ki te taiora mō', 'Kāore te taiora mō'],
      ['ngā kōrero tahua kua whakaaetia e te wharekai', 'ngā kōrero tahua i tēnei hononga'],
    ],
  },
  es: {
    verified: [
      ['nuestro menú aprobado', 'el menú firmado de este enlace'],
      ['el menú aprobado', 'el menú firmado de este enlace'],
      ['platos aprobados', 'platos del menú firmado'],
      ['plato aprobado', 'plato del menú firmado'],
      ['opciones aprobadas', 'opciones del menú firmado'],
      ['opción aprobada', 'opción del menú firmado'],
      ['Menú aprobado', 'Menú firmado'],
      ['menú aprobado', 'menú firmado'],
      ['{shown} de {total} aprobados', '{shown} de {total} platos'],
      ['nutrición aprobada por el dueño', 'nutrición del menú firmado'],
      ['aún no está aprobada por el dueño para clientes', 'no está incluida en el menú firmado'],
      ['la información del menú aprobada por la cafetería', 'la información del menú firmada por la cafetería en este enlace'],
    ],
    unverified: [
      ['nuestro menú aprobado', 'el menú de este enlace (no verificado)'],
      ['el menú aprobado', 'el menú de este enlace (no verificado)'],
      ['platos aprobados', 'platos de este enlace'],
      ['plato aprobado', 'plato de este enlace'],
      ['opciones aprobadas', 'opciones de este enlace'],
      ['opción aprobada', 'opción de este enlace'],
      ['Menú aprobado', 'Menú de este enlace (no verificado)'],
      ['menú aprobado', 'menú de este enlace (no verificado)'],
      ['{shown} de {total} aprobados', '{shown} de {total} platos'],
      ['nutrición aprobada por el dueño', 'nutrición de este enlace'],
      ['aún no está aprobada por el dueño para clientes', 'no está incluida en este enlace'],
      ['la información del menú aprobada por la cafetería', 'la información del menú de este enlace'],
      ['Aún no hay platos aprobados para mostrar', 'No hay platos en este enlace'],
    ],
  },
  hi: {
    verified: [
      ['हमारे स्वीकृत मेनू', 'इस लिंक के हस्ताक्षरित मेनू'],
      ['स्वीकृत मेनू', 'हस्ताक्षरित मेनू'],
      ['स्वीकृत आइटम', 'हस्ताक्षरित मेनू के आइटम'],
      ['स्वीकृत विकल्प', 'हस्ताक्षरित मेनू के विकल्प'],
      ['{total} स्वीकृत में से {shown}', '{total} में से {shown} आइटम'],
      ['मालिक-स्वीकृत पोषण', 'हस्ताक्षरित मेनू का पोषण'],
      ['मालिक द्वारा ग्राहकों के लिए स्वीकृत नहीं है', 'हस्ताक्षरित मेनू में शामिल नहीं है'],
      ['कैफ़े द्वारा स्वीकृत मेनू जानकारी', 'कैफ़े द्वारा इस लिंक में हस्ताक्षरित मेनू जानकारी'],
    ],
    unverified: [
      ['हमारे स्वीकृत मेनू', 'इस लिंक के मेनू (सत्यापित नहीं)'],
      ['स्वीकृत मेनू', 'इस लिंक का मेनू (सत्यापित नहीं)'],
      ['स्वीकृत आइटम', 'इस लिंक के आइटम'],
      ['स्वीकृत विकल्प', 'इस लिंक के विकल्प'],
      ['{total} स्वीकृत में से {shown}', '{total} में से {shown} आइटम'],
      ['मालिक-स्वीकृत पोषण', 'इस लिंक का पोषण'],
      ['मालिक द्वारा ग्राहकों के लिए स्वीकृत नहीं है', 'इस लिंक में शामिल नहीं है'],
      ['कैफ़े द्वारा स्वीकृत मेनू जानकारी', 'इस लिंक की मेनू जानकारी'],
      ['अभी दिखाने के लिए कोई स्वीकृत आइटम नहीं है', 'इस लिंक में कोई आइटम नहीं है'],
    ],
  },
};

const STAFF_ONLY_KEYS = new Set(['subtitleStaff', 'warningSubStaff', 'noApprovedStaff']);

/** Strings adjusted for where the menu came from (see MenuProvenance). */
export function getProvenanceStrings(
  language: AskLanguage | undefined,
  provenance: MenuProvenance,
): AskStrings {
  const base = getAskStrings(language);
  if (provenance === 'device') return base;
  const swaps = PROVENANCE_SWAPS[language ?? 'en']?.[provenance] ?? PROVENANCE_SWAPS.en[provenance];
  const apply = (text: string): string => {
    let out = text;
    for (const [from, to] of swaps) out = out.split(from).join(to);
    return out;
  };
  const result = { ...base } as unknown as Record<string, unknown>;
  for (const [key, value] of Object.entries(base)) {
    if (STAFF_ONLY_KEYS.has(key)) continue;
    if (typeof value === 'string') result[key] = apply(value);
    else if (Array.isArray(value)) result[key] = value.map((v) => (typeof v === 'string' ? apply(v) : v));
  }
  const strings = result as unknown as AskStrings;
  strings.subtitleCustomer =
    provenance === 'verified' ? base.subtitleCustomerSigned : base.subtitleCustomerUnverified;
  strings.approvedMenu = base.menuHeading;
  strings.approvedCount = base.itemsCount;
  return strings;
}

/** Fill {placeholder} tokens in a template. */
export function formatAsk(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) =>
    key in values ? String(values[key]) : match,
  );
}

/**
 * Common non-English question phrases -> English keywords the menu parser
 * understands. Longest phrases first so e.g. "sin gluten" wins over "sin".
 * Item names are English and pass through untouched.
 */
const PHRASE_MAP: Array<[string, string]> = [
  // Spanish
  ['sin frutos secos', 'nut-free'], ['sin gluten', 'gluten-free'],
  ['sin lácteos', 'dairy-free'], ['sin lactosa', 'dairy-free'],
  ['sin cafeína', 'no caffeine'], ['para niños', 'kids'],
  ['qué opciones', 'what options'], ['que opciones', 'what options'],
  ['calorías', 'calories'], ['proteína', 'protein'],
  ['carbohidratos', 'carbs'], ['nutrición', 'nutrition'],
  ['vegetarianas', 'vegetarian'], ['vegetarianos', 'vegetarian'],
  ['vegetariana', 'vegetarian'], ['vegetariano', 'vegetarian'],
  ['veganas', 'vegan'], ['veganos', 'vegan'],
  ['vegana', 'vegan'], ['vegano', 'vegan'], ['niños', 'kids'],
  ['alérgico', 'allergic'], ['alérgica', 'allergic'], ['alergia', 'allergy'],
  ['contiene', 'contains'], ['quitar', 'remove'], ['sin', 'without'],
  ['queso', 'cheese'], ['leche', 'milk'], ['huevo', 'egg'],
  ['cebolla', 'onion'], ['tomate', 'tomato'], ['pollo', 'chicken'],
  ['mayonesa', 'mayo'], ['nueces', 'nuts'], ['maní', 'peanut'],
  ['azúcar', 'sugar'], ['picante', 'spicy'], ['café', 'coffee'],
  ['grasa', 'fat'], ['menú', 'menu'], ['pan', 'bread'], ['sal', 'salt'],
  // Te reo Māori
  ['kāore he gluten', 'gluten-free'], ['kore hua kararehe', 'vegan'],
  ['mō ngā tamariki', 'kids'], ['ngā kōwhiringa', 'options'],
  ['kore gluten', 'gluten-free'], ['kore miraka', 'dairy-free'],
  ['kore nati', 'nut-free'], ['kore caffeine', 'no caffeine'],
  ['kore kawhe', 'no caffeine'], ['kore mīti', 'vegetarian'],
  ['tahua kai', 'menu'], ['warowaihā', 'carbs'], ['tamariki', 'kids'],
  ['pāwera', 'allergy'], ['kaora', 'calories'], ['pūmua', 'protein'],
  ['ngako', 'fat'], ['tango', 'remove'], ['kore', 'without'],
  ['tīhi', 'cheese'], ['miraka', 'milk'], ['hēki', 'egg'],
  ['aniana', 'onion'], ['tōmato', 'tomato'], ['heihei', 'chicken'],
  ['pīnati', 'peanut'], ['parāoa', 'bread'], ['huka', 'sugar'],
  ['kikini', 'spicy'], ['kawhe', 'coffee'], ['nati', 'nuts'], ['tote', 'salt'],
  // Hindi
  ['ग्लूटेन-मुक्त', 'gluten-free'], ['ग्लूटेन मुक्त', 'gluten-free'],
  ['डेयरी-मुक्त', 'dairy-free'], ['नट-मुक्त', 'nut-free'],
  ['बिना कैफीन', 'no caffeine'], ['कैफीन नहीं', 'no caffeine'],
  ['बच्चों के लिए', 'kids'], ['क्या विकल्प', 'what options'],
  ['शाकाहारी', 'vegetarian'], ['वीगन', 'vegan'], ['बच्चों', 'kids'],
  ['कैलोरी', 'calories'], ['प्रोटीन', 'protein'], ['कार्ब्स', 'carbs'],
  ['पोषण', 'nutrition'], ['एलर्जी', 'allergy'], ['हटाकर', 'remove'],
  ['हटाओ', 'remove'], ['बिना', 'without'], ['चीज़', 'cheese'],
  ['दूध', 'milk'], ['अंडा', 'egg'], ['प्याज़', 'onion'],
  ['टमाटर', 'tomato'], ['चिकन', 'chicken'], ['मेवे', 'nuts'],
  ['मूंगफली', 'peanut'], ['ब्रेड', 'bread'], ['चीनी', 'sugar'],
  ['नमक', 'salt'], ['मसालेदार', 'spicy'], ['कॉफ़ी', 'coffee'],
  ['कॉफी', 'coffee'], ['वसा', 'fat'], ['मेनू', 'menu'],
];

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Lowercase + translate known phrases to English parser keywords. */
export function normalizeAskQuestion(question: string): string {
  let text = ` ${question.toLowerCase()} `;
  const sorted = [...PHRASE_MAP].sort((a, b) => b[0].length - a[0].length);
  for (const [phrase, english] of sorted) {
    const pattern = new RegExp(
      `(?<![\\p{L}\\p{N}])${escapeRegExp(phrase)}(?![\\p{L}\\p{N}])`,
      'gu',
    );
    text = text.replace(pattern, english);
  }
  return text;
}
