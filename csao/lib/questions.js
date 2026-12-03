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

// SQL condition: true once every question has an answer, which locks them.
export const ALL_ANSWERED = QUESTIONS.map((q) => `${q.key} IS NOT NULL`).join(' AND ');
