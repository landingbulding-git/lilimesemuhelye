// The questions asked after a resident signs up. Shared by the page, the
// answers endpoint and the admin list. `key` is also the database column.

export const QUESTIONS = [
  {
    key: 'smartphone',
    short: 'Okostelefon',
    text: 'Van okostelefonod, amivel be tudsz kapcsolódni a foglalkozásra?',
    options: { yes: 'Igen, van.', no: 'Nincs (nem kizáró ok)' },
  },
  {
    key: 'days',
    short: 'Napok',
    text: 'Mely napokon volna időd részt venni a foglalkozásokon?',
    options: { weekday: 'Hétköznap', weekend: 'Hétvégén', any: 'Bármelyik' },
  },
  {
    key: 'times',
    short: 'Időpontok',
    text: 'Milyen időpontokban volna időd részt venni a foglalkozásokon?',
    options: { morning: 'Délelőtt', afternoon: 'Délután', any: 'Bármelyik' },
  },
  {
    key: 'stay',
    short: 'Tervezett tartózkodás',
    text: 'Milyen hosszútávon tervezel az otthonban tartózkodni?',
    options: { days: 'Napok', weeks: 'Hetek', months: 'Hónapok' },
  },
];

// Bump the version whenever the wording changes, so each acceptance stays traceable.
export const DECLARATION = {
  version: '1',
  title: 'Mielőtt befejezed',
  intro: 'Kijelentem, hogy:',
  points: [
    'jelenleg nem vagyok akut krízisállapotban, és nem állok olyan pszichiátriai vagy pszichológiai kezelés alatt, amely kizárná a részvételt az önismereti munkában;',
    'ha lelki egészségem miatt szakemberhez járok, egyeztettem vele a részvételt, és jóváhagyta;',
    'tudom, hogy a mesefoglalkozás nem terápia, és nem helyettesíti az orvosi kezelést.',
  ],
  accept: 'Elolvastam, és elfogadom.',
  unsure: 'Ha valamiben bizonytalan vagy, semmi baj: zárd be az oldalt, és megbeszéljük személyesen.',
  submit: 'Befejezem',
};
