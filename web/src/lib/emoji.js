// Guess a fitting emoji for a new category name (ru + en keywords).
const RULES = [
  [/коф|coffee|кафе|cafe|латте|капуч/, '☕️'],
  [/такси|taxi|uber|яндекс go/, '🚕'],
  [/метро|автобус|транспорт|transport|bus|metro|проезд|электрич|train|поезд/, '🚇'],
  [/бенз|топлив|азс|fuel|gas|petrol/, '⛽️'],
  [/машин|авто|car|парков|parking|мойк/, '🚗'],
  [/продукт|еда|grocer|food|супермарк|магаз|пятёроч|перекрёст|магнит|ашан/, '🛒'],
  [/ресторан|restaurant|ужин|dinner|обед|lunch|бургер|пицц|pizza|суши|sushi|доставк|delivery/, '🍽️'],
  [/алко|пив|beer|вин|wine|бар\b|bar\b/, '🍷'],
  [/квартир|аренд|rent|жиль|ипотек|mortgage|дом\b|home/, '🏠'],
  [/жкх|коммунал|utilit|свет|электр|вода|газ\b/, '💡'],
  [/связь|телефон|phone|интернет|internet|мобил/, '📱'],
  [/подписк|subscri|netflix|spotify|музык|music|кино|movie|cinema/, '🎬'],
  [/игр|game|steam|playstation|xbox/, '🎮'],
  [/здоров|health|аптек|pharm|лекар|врач|doctor|медиц|стомат|dent/, '💊'],
  [/спорт|sport|зал|gym|фитнес|fitness|бассейн/, '🏋️'],
  [/одежд|cloth|обув|shoe|шмот/, '👕'],
  [/красот|beauty|парикм|барбер|салон|космет/, '💅'],
  [/подар|gift|present/, '🎁'],
  [/путеш|travel|отпуск|vacation|отел|hotel|билет|ticket|авиа|flight|самол/, '✈️'],
  [/образов|educat|курс|course|учеб|книг|book|школ|school/, '📚'],
  [/дет|kid|child|ребён|ребен|игрушк/, '🧸'],
  [/живот|pet|кот|cat\b|собак|dog|ветерин/, '🐾'],
  [/техник|tech|гаджет|gadget|электрон|компьют|computer|ноут/, '💻'],
  [/ремонт|repair|строй|инструм/, '🛠️'],
  [/налог|tax|штраф|fine|комисс|fee|банк|bank/, '🏦'],
  [/кредит|loan|долг|debt/, '💳'],
  [/благотв|charity|donat|пожертв/, '❤️'],
  [/сигар|табак|вейп|smok/, '🚬'],
  [/зарплат|salary|оклад|аванс/, '💼'],
  [/прем|bonus/, '🏆'],
  [/фриланс|freelanc|подработ|side/, '💻'],
  [/кешбэк|кэшбек|cashback|процент|interest|вклад|дивиденд|dividend|инвест|invest/, '📈'],
  [/продаж|sale|авито/, '🏷️'],
];

export function guessEmoji(name) {
  const s = (name || '').toLowerCase();
  for (const [re, e] of RULES) if (re.test(s)) return e;
  return '';
}
