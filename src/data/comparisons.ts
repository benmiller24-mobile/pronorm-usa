/*
  Brand comparison data for /compare/*.

  Rules for editing this file:
  - Pronorm facts must match the rest of pronormusa.com (FAQ, About, Why Pronorm).
  - Every competitor fact needs a public source in `sources`. No competitor prices:
    neither brand publishes a US price list, so we tell readers to compare quotes.
  - Each page must say plainly where the other brand is the better choice.
  - Do not set Pronorm's US dealer or showroom footprint against another brand's.
    No showroom counts, state lists, or "local showroom" comparisons on these pages.
*/

export interface ComparisonRow {
  label: string;
  pronorm: string;
  other: string;
}

export interface ComparisonFaq {
  q: string;
  a: string;
}

export interface ComparisonSource {
  label: string;
  url: string;
}

export interface Comparison {
  slug: string;
  brand: string;
  title: string;
  description: string;
  summary: string;
  rows: ComparisonRow[];
  choosePronorm: string[];
  chooseOther: string[];
  faqs: ComparisonFaq[];
  sources: ComparisonSource[];
}

export const LAST_REVIEWED = '2026-11-30';

/* Shared Pronorm facts, stated once so the comparison pages cannot drift apart. */
export const pronormFacts = {
  founded: 'Building kitchens in Vlotho, Germany since 1972',
  madeIn: 'Vlotho, Eastern Westphalia, Germany',
  lines: 'Y-line and X-line (handleless) and Proline128 (handled), combinable in one kitchen',
  depth: '625 mm base cabinet depth on Y-line and X-line, 615 mm on Proline128, as standard for US orders',
  price: 'Typical installed kitchens run $40,000 to $150,000+',
  leadTime: 'Factory production typically 6 to 9 weeks, plus about 6 weeks ocean shipping',
  hardware: 'Blum, Hettich, and Grass; soft-close standard',
};

export const comparisons: Comparison[] = [
  {
    slug: 'pronorm-vs-leicht',
    brand: 'Leicht',
    title: 'Pronorm vs Leicht: German Kitchens Compared',
    description:
      'Pronorm vs Leicht for a US kitchen: where each is made, cabinet depths, handleless lines, lead times, and how to compare quotes.',
    summary:
      'Both are German-made fitted kitchens sold through independent US showrooms. Leicht is the longer-established name with US architects. Pronorm ships cabinets up to 625 mm deep as standard for US rooms, gives its dealers protected territories, and is generally quoted in the premium mid-range. Have the same plan quoted by each.',
    rows: [
      { label: 'Company', pronorm: pronormFacts.founded, other: 'Founded 1928 by brothers Alois and Josef Leicht' },
      { label: 'Made in', pronorm: pronormFacts.madeIn, other: 'Waldstetten, Swabia, Germany' },
      { label: 'Product structure', pronorm: pronormFacts.lines, other: 'Multiple door programs within one cabinet system, handled and handleless' },
      { label: 'Cabinet depth for US rooms', pronorm: pronormFacts.depth, other: 'Ask the showroom which base and tall depths it orders for US appliances' },
      { label: 'Price position', pronorm: pronormFacts.price, other: 'No published US price list; compare written quotes on the same plan' },
      { label: 'Lead time', pronorm: pronormFacts.leadTime, other: 'Quoted by the showroom per order' },
    ],
    choosePronorm: [
      'You want a German fitted kitchen planned at American depths from the standard catalog, without custom-depth upcharges.',
      'You want to mix handleless and handled fronts in one kitchen on one platform.',
      'You value a dealer with a protected territory.',
    ],
    chooseOther: [
      'You want a brand with decades of US architect presence behind it.',
      'A specific Leicht door program or finish is what you have fallen for.',
    ],
    faqs: [
      { q: 'Does Pronorm cost less than Leicht?', a: 'Neither brand publishes a US price list, and the final number depends on the plan, fronts, and appliances. Typical installed Pronorm kitchens run $40,000 to $150,000+. The only reliable comparison is to have the same floor plan quoted in writing by a Pronorm showroom and a Leicht showroom.' },
      { q: 'Are Pronorm and Leicht both made in Germany?', a: 'Yes. Pronorm builds in Vlotho, Eastern Westphalia. Leicht builds in Waldstetten, Swabia. Both ship finished kitchens to US dealers.' },
      { q: 'Do Pronorm kitchens fit American appliances?', a: 'Pronorm ships base cabinets 625 mm deep on Y-line and X-line, and 615 mm deep on Proline128, as standard for US orders, a depth planned around American rooms and appliances. The factory still builds in millimeters, and your dealer checks each appliance against the plan.' },
    ],
    sources: [
      { label: 'Leicht company profile, Archilovers', url: 'https://www.archilovers.com/teams/616576/leicht-kuchen.html' },
      { label: 'Pronorm manufacturing history, KBzine', url: 'https://thekbzine.com/pages/17049/pronorm_announces_new_managing_directors_as_heinz_hachmeiser_retires/' },
    ],
  },
  {
    slug: 'pronorm-vs-bauformat',
    brand: 'Bauformat',
    title: 'Pronorm vs Bauformat: German Kitchens Compared',
    description:
      'Pronorm vs Bauformat for a US kitchen: factories, price ladder, American cabinet depths, handleless lines, and how to compare quotes.',
    summary:
      'Both are German-made frameless kitchens sold through US dealers. Bauformat offers a wide price ladder that reaches lower entry points. Pronorm sells one platform across three combinable lines, ships cabinets up to 625 mm deep as standard for US rooms, and gives its dealers protected territories. Budget-led projects often start with Bauformat. Projects led by fit and finish at American depths should get a Pronorm quote alongside.',
    rows: [
      { label: 'Company', pronorm: pronormFacts.founded, other: 'Family group founded 1917, now in its third generation; sister brand burger' },
      { label: 'Made in', pronorm: pronormFacts.madeIn, other: 'Löhne (Eastern Westphalia) and Burg near Magdeburg, Germany' },
      { label: 'Product structure', pronorm: pronormFacts.lines, other: 'Trade press describes ten price points, from entry level to premium' },
      { label: 'Cabinet depth for US rooms', pronorm: pronormFacts.depth, other: 'Ask the dealer which base and tall depths it orders for US appliances' },
      { label: 'Price position', pronorm: pronormFacts.price, other: 'No published US price list; compare written quotes on the same plan' },
      { label: 'Lead time', pronorm: pronormFacts.leadTime, other: 'Quoted by the dealer per order' },
    ],
    choosePronorm: [
      'You want American-depth base cabinets from the standard catalog.',
      'You want handleless and handled fronts on one platform, with more than 260 front variants.',
      'You prefer a dealer who holds a protected territory and is not competing with a second showroom of the same brand down the road.',
    ],
    chooseOther: [
      'Your budget needs an entry-level German price group. Bauformat reaches lower price points than Pronorm does.',
      'You are a developer or multifamily buyer who wants the group’s burger line.',
    ],
    faqs: [
      { q: 'Does Bauformat cost less than Pronorm?', a: 'It can. Bauformat spans roughly ten price groups, including entry-level groups below where Pronorm starts. At comparable fronts and hardware the two are close enough that only written quotes on the same plan will tell you. Typical installed Pronorm kitchens run $40,000 to $150,000+.' },
      { q: 'Are Pronorm and Bauformat made in the same place?', a: 'Nearly. Pronorm builds in Vlotho and Bauformat in Löhne, a few miles apart in the Eastern Westphalia kitchen region. Bauformat has a second factory in Burg near Magdeburg.' },
      { q: 'Which is better quality, Pronorm or Bauformat?', a: 'Both are German-engineered frameless systems using major-brand hardware. Pronorm manufactures to a 0.1 mm tolerance and uses Blum, Hettich, and Grass with soft-close as standard. Compare the specific price group you are quoted in each brand rather than the brand names.' },
      { q: 'Does Pronorm offer American cabinet depths?', a: 'Yes. Pronorm ships base cabinets 625 mm deep on Y-line and X-line, and 615 mm deep on Proline128, as standard for US orders. The factory builds in millimeters; the depth is planned for American rooms and appliances.' },
    ],
    sources: [
      { label: 'Bauformat company portrait', url: 'https://www.bauformat.de/en/company/company-portrait' },
      { label: 'Bauformat USA profile, Surface & Panel', url: 'https://surfaceandpanel.com/next-level-panel-processing' },
      { label: 'Pronorm manufacturing history, KBzine', url: 'https://thekbzine.com/pages/17049/pronorm_announces_new_managing_directors_as_heinz_hachmeiser_retires/' },
    ],
  },
  {
    slug: 'pronorm-vs-nobilia',
    brand: 'Nobilia',
    title: 'Pronorm vs Nobilia: German Kitchens Compared',
    description:
      'Pronorm vs Nobilia for a US kitchen: scale, US availability, price position, American cabinet depths, customization, and how to compare quotes.',
    summary:
      'Nobilia is Europe’s largest kitchen manufacturer and the value benchmark for German kitchens. Pronorm is a smaller made-to-order maker positioned a step above on fronts, customization, and fit. Nobilia usually wins on entry price. Pronorm is the stronger pick when the room needs American-depth cabinets, a mix of handleless and handled fronts, or more made-to-measure flexibility.',
    rows: [
      { label: 'Company', pronorm: pronormFacts.founded, other: 'Founded 1945; Europe’s largest kitchen manufacturer' },
      { label: 'Made in', pronorm: pronormFacts.madeIn, other: 'Verl, Eastern Westphalia, Germany' },
      { label: 'Scale', pronorm: 'Mid-size maker of made-to-order kitchens', other: 'About €1.66 billion in annual turnover and more than 4,500 employees; roughly every third kitchen sold in Germany' },
      { label: 'Cabinet depth for US rooms', pronorm: pronormFacts.depth, other: 'Ask the dealer which base and tall depths it orders for US appliances' },
      { label: 'Price position', pronorm: pronormFacts.price, other: 'Positioned on value for money; no published US price list' },
      { label: 'Lead time', pronorm: pronormFacts.leadTime, other: 'Quoted by the dealer per order' },
    ],
    choosePronorm: [
      'You want American-depth base cabinets as standard.',
      'You want handleless Y-line or X-line fronts combined with handled Proline128 in one kitchen.',
      'You want a dealer with a protected territory and direct factory support from a small US team.',
    ],
    chooseOther: [
      'Entry price is the deciding factor. Nobilia’s scale makes it hard to beat on cost.',
      'The kitchen is a rental, a secondary home, or a developer unit where a standard European specification is fine.',
    ],
    faqs: [
      { q: 'Does Nobilia cost less than Pronorm?', a: 'Usually, at entry level. Nobilia is Europe’s largest kitchen manufacturer and is positioned on value for money. Pronorm sits above it in the premium mid-range, with typical installed kitchens at $40,000 to $150,000+. Compare written quotes on the same plan.' },
      { q: 'Does Pronorm offer better quality than Nobilia?', a: 'They are built for different briefs. Nobilia is engineered for volume and value. Pronorm is made to order with a 0.1 mm manufacturing tolerance, over 100 front options, and Blum, Hettich, and Grass hardware with soft-close as standard.' },
      { q: 'Are Pronorm and Nobilia both German?', a: 'Yes. Both are manufactured in Eastern Westphalia: Pronorm in Vlotho and Nobilia in Verl.' },
    ],
    sources: [
      { label: 'Nobilia company facts', url: 'https://www.nobilia.de/en/company/' },
      { label: 'Nobilia profile, ArchDaily', url: 'https://www.archdaily.com/catalog/us/companies/5086/nobilia' },
      { label: 'Nobilia factory tour report, Surface & Panel', url: 'https://surfaceandpanel.com/group-tours-poggenpohl-and-nobilia-day-three' },
      { label: 'Pronorm manufacturing history, KBzine', url: 'https://thekbzine.com/pages/17049/pronorm_announces_new_managing_directors_as_heinz_hachmeiser_retires/' },
    ],
  },
  {
    slug: 'pronorm-vs-siematic',
    brand: 'SieMatic',
    title: 'Pronorm vs SieMatic: German Kitchens Compared',
    description:
      'Pronorm vs SieMatic for a US kitchen: luxury versus premium mid-range, American cabinet depths, handleless design, and how to compare quotes.',
    summary:
      'SieMatic is one of the best-known German luxury kitchen names, with a long history in the US. Pronorm is positioned in the premium mid-range below it, with the same German system engineering and major-brand hardware. Choose SieMatic for the name, the style collections, and a luxury showroom experience. Choose Pronorm when you want the German fitted-kitchen result at a lower ticket and at American cabinet depths.',
    rows: [
      { label: 'Company', pronorm: pronormFacts.founded, other: 'Founded 1929 by August Siekmann' },
      { label: 'Made in', pronorm: pronormFacts.madeIn, other: 'Löhne, Eastern Westphalia, Germany' },
      { label: 'Design structure', pronorm: pronormFacts.lines, other: 'Three style collections: Pure, Urban, and Classic' },
      { label: 'Cabinet depth for US rooms', pronorm: pronormFacts.depth, other: 'Ask the showroom which base and tall depths it orders for US appliances' },
      { label: 'Price position', pronorm: `${pronormFacts.price}; premium mid-range`, other: 'Luxury segment; no published US price list' },
      { label: 'Lead time', pronorm: pronormFacts.leadTime, other: 'Quoted by the showroom per order' },
    ],
    choosePronorm: [
      'You want German system engineering without a luxury-brand premium.',
      'You want American-depth base cabinets as standard.',
      'You want to put more of the budget into appliances, stone, or lighting.',
    ],
    chooseOther: [
      'The SieMatic name and its style collections are part of what you are buying.',
      'You want a luxury showroom experience and a brand your architect already specifies.',
    ],
    faqs: [
      { q: 'Does Pronorm cost less than SieMatic?', a: 'Generally yes. Pronorm is positioned in the premium mid-range, with typical installed kitchens at $40,000 to $150,000+. SieMatic sells in the luxury segment. Neither publishes a US price list, so compare written quotes on the same plan.' },
      { q: 'Does Pronorm match SieMatic on quality?', a: 'Both are German fitted-kitchen systems made in Eastern Westphalia. Pronorm manufactures to a 0.1 mm tolerance and uses Blum, Hettich, and Grass hardware with soft-close as standard. SieMatic adds luxury materials and brand prestige. Compare the specific specification you are quoted.' },
      { q: 'Are Pronorm and SieMatic made near each other?', a: 'Yes. Pronorm builds in Vlotho and SieMatic in Löhne, neighboring towns in the Eastern Westphalia kitchen region.' },
      { q: 'Does Pronorm make handleless kitchens like SieMatic?', a: 'Yes. Y-line uses an integrated aluminum grip profile and X-line a curved C-shaped profile. Both can be combined with handled Proline128 fronts in one kitchen.' },
    ],
    sources: [
      { label: 'SieMatic company history', url: 'https://siematic.com/company/press-release/review-siematic-id-days-2020/' },
      { label: 'SieMatic at KBIS 2022', url: 'https://siematic.com/company/news/kbis-2022/' },
      { label: 'SieMatic, Wikipedia', url: 'https://en.wikipedia.org/wiki/SieMatic' },
      { label: 'Pronorm manufacturing history, KBzine', url: 'https://thekbzine.com/pages/17049/pronorm_announces_new_managing_directors_as_heinz_hachmeiser_retires/' },
    ],
  },
  {
    slug: 'pronorm-vs-hacker',
    brand: 'Häcker',
    title: 'Pronorm vs Häcker: German Kitchens Compared',
    description:
      'Pronorm vs Häcker for a US kitchen: factories, product lines, American cabinet depths, and how to compare quotes.',
    summary:
      'Häcker is one of Germany’s large family-owned kitchen makers, with five factories and a line built for North America. Pronorm is a made-to-order maker from the same region, sold through dealers with protected territories. Pronorm is the pick when you want one platform that mixes handleless and handled fronts and a dealer who is not sharing the territory.',
    rows: [
      { label: 'Company', pronorm: pronormFacts.founded, other: 'Founded 1898 by Hermann Häcker as a joinery; owner-managed family business' },
      { label: 'Made in', pronorm: pronormFacts.madeIn, other: 'Five factories in Rödinghausen and Venne, Germany' },
      { label: 'Product structure', pronorm: pronormFacts.lines, other: 'Two lines: systemat (premium) and concept130; systemat 3.0 was developed for the North American market' },
      { label: 'Cabinet depth for US rooms', pronorm: pronormFacts.depth, other: 'Ask the dealer which base and tall depths it orders for US appliances' },
      { label: 'Price position', pronorm: pronormFacts.price, other: 'The company describes its range as value-driven to premium; no published US price list' },
      { label: 'Lead time', pronorm: pronormFacts.leadTime, other: 'Quoted by the dealer per order' },
    ],
    choosePronorm: [
      'You want handleless Y-line or X-line and handled Proline128 fronts combined on one platform.',
      'You want American-depth base cabinets as standard.',
      'You prefer a dealer who holds a protected territory.',
    ],
    chooseOther: [
      'You want a line developed for the North American market, such as systemat 3.0.',
      'A specific systemat front or colour is what you have fallen for.',
    ],
    faqs: [
      { q: 'Does Pronorm cost less than Häcker?', a: 'Neither brand publishes a US price list. Häcker spans a value-driven line and a premium line, so the answer depends on which line you are quoted. Typical installed Pronorm kitchens run $40,000 to $150,000+. Have the same floor plan quoted in writing by both.' },
      { q: 'Are Pronorm and Häcker made near each other?', a: 'Yes. Pronorm builds in Vlotho and Häcker in Rödinghausen and Venne. Both are in the kitchen-making region of north-west Germany.' },
      { q: 'Which is bigger, Pronorm or Häcker?', a: 'Häcker. It runs five factories and exports to more than 60 countries. Pronorm is a smaller made-to-order manufacturer with one site in Vlotho.' },
      { q: 'Does Pronorm offer American cabinet depths?', a: 'Yes. Pronorm ships base cabinets 625 mm deep on Y-line and X-line, and 615 mm deep on Proline128, as standard for US orders. The factory builds in millimeters; the depth is planned for American rooms and appliances.' },
    ],
    sources: [
      { label: 'Häcker company history', url: 'https://www.haecker-kuechen.com/en/quality' },
      { label: 'Häcker 2023 review (factories)', url: 'https://www.haecker-kuechen.com/en/media/review-of-the-year-haecker-takes-stock-of-its-activities-in-2023' },
      { label: 'NKBA Global Connect on Häcker systemat 3.0', url: 'https://kb.nkba.org/globalconnect/blog/haecker-kitchens-joins-nkba-global-connect-subscription-program' },
      { label: 'Häcker at KBB Birmingham 2026 (line positioning)', url: 'https://www.haecker-kuechen.com/en/media/kbb-premiere-haecker-praesentiert-in-birmingham-ein-breites-designspektrum' },
      { label: 'Pronorm manufacturing history, KBzine', url: 'https://thekbzine.com/pages/17049/pronorm_announces_new_managing_directors_as_heinz_hachmeiser_retires/' },
    ],
  },
  {
    slug: 'pronorm-vs-poggenpohl',
    brand: 'Poggenpohl',
    title: 'Pronorm vs Poggenpohl: German Kitchens Compared',
    description:
      'Pronorm vs Poggenpohl for a US kitchen: heritage, ownership, product lines, American cabinet depths, and how to compare quotes.',
    summary:
      'Poggenpohl is the oldest of the German kitchen names, founded in 1892 and sold as luxury kitchen architecture. Pronorm sits in the premium mid-range below it, built in the same region with major-brand hardware. Choose Poggenpohl for the heritage, the signature design lines, and a flagship showroom. Choose Pronorm when you want a German fitted kitchen at a lower ticket and at American cabinet depths.',
    rows: [
      { label: 'Company', pronorm: pronormFacts.founded, other: 'Founded 1892 by Friedemir Poggenpohl; part of the Jomoo Group since 2020' },
      { label: 'Made in', pronorm: pronormFacts.madeIn, other: 'Herford, Eastern Westphalia, Germany' },
      { label: 'Design structure', pronorm: pronormFacts.lines, other: 'Named design lines including +SEGMENTO, +MODO, +VENOVO, and +STAGE' },
      { label: 'Cabinet depth for US rooms', pronorm: pronormFacts.depth, other: 'Ask the showroom which base and tall depths it orders for US appliances' },
      { label: 'Price position', pronorm: `${pronormFacts.price}; premium mid-range`, other: 'Positioned as luxury kitchen architecture; no published US price list' },
      { label: 'Lead time', pronorm: pronormFacts.leadTime, other: 'Quoted by the showroom per order' },
    ],
    choosePronorm: [
      'You want German system engineering without a luxury-brand premium.',
      'You want American-depth base cabinets as standard.',
      'You want to put more of the budget into appliances and stone.',
    ],
    chooseOther: [
      'The Poggenpohl name and its 130-year history are part of what you are buying.',
      'You want a signature design such as +MODO or +SEGMENTO.',
    ],
    faqs: [
      { q: 'Does Pronorm cost less than Poggenpohl?', a: 'Generally yes. Pronorm is positioned in the premium mid-range, with typical installed kitchens at $40,000 to $150,000+. Poggenpohl sells as a luxury brand. Neither publishes a US price list, so compare written quotes on the same plan.' },
      { q: 'Are Pronorm and Poggenpohl made near each other?', a: 'Yes. Pronorm builds in Vlotho and Poggenpohl in Herford, neighboring towns in the Eastern Westphalia kitchen region.' },
      { q: 'Who owns Poggenpohl?', a: 'Poggenpohl has been part of the Jomoo Group since 2020. Its kitchens are still manufactured in Herford, Germany. Pronorm manufactures in Vlotho, Germany.' },
      { q: 'Does Pronorm make handleless kitchens like Poggenpohl +SEGMENTO?', a: 'Yes. Pronorm Y-line uses an integrated grip profile and X-line a curved C-shaped profile. Both can be combined with handled Proline128 fronts in one kitchen.' },
    ],
    sources: [
      { label: 'Poggenpohl 125th anniversary release', url: 'https://prnewswire.com/news-releases/modern-kitchen-pioneer-poggenpohl-celebrates-125th-anniversary-300620588.html' },
      { label: 'Poggenpohl, Wikipedia (ownership)', url: 'https://en.wikipedia.org/wiki/Poggenpohl' },
      { label: 'Poggenpohl product brochure (design lines)', url: 'https://download.architonic.com/pdf1/3100569/poggenpohl-thestandard-en.pdf' },
      { label: 'Poggenpohl SoHo showroom, Aspire Design and Home', url: 'https://aspiremetro.com/poggenpohl-anniversary-new-showroom/' },
      { label: 'Pronorm manufacturing history, KBzine', url: 'https://thekbzine.com/pages/17049/pronorm_announces_new_managing_directors_as_heinz_hachmeiser_retires/' },
    ],
  },
  {
    slug: 'pronorm-vs-bulthaup',
    brand: 'Bulthaup',
    title: 'Pronorm vs Bulthaup: German Kitchens Compared',
    description:
      'Pronorm vs Bulthaup for a US kitchen: Bavaria versus Westphalia, single-brand showrooms versus independent dealers, product systems, American cabinet depths, and quotes.',
    summary:
      'Bulthaup is the architect’s minimalist benchmark, made in Bavaria and sold only through bulthaup showrooms and authorized partners. Pronorm is a premium mid-range fitted kitchen from Eastern Westphalia sold through independent dealers. Choose Bulthaup when its design language is the brief. Choose Pronorm when you want a wide choice of fronts and lines, American cabinet depths, and a lower ticket.',
    rows: [
      { label: 'Company', pronorm: pronormFacts.founded, other: 'Founded 1949 by Martin Bulthaup; still family-owned' },
      { label: 'Made in', pronorm: pronormFacts.madeIn, other: 'Aich, Bodenkirchen, Lower Bavaria, Germany' },
      { label: 'Product structure', pronorm: pronormFacts.lines, other: 'Three systems: b3, b2, and b Solitaire' },
      { label: 'Cabinet depth for US rooms', pronorm: pronormFacts.depth, other: 'Ask the showroom which base and tall depths it orders for US appliances' },
      { label: 'Price position', pronorm: `${pronormFacts.price}; premium mid-range`, other: 'No published US price list; compare written quotes on the same plan' },
      { label: 'Lead time', pronorm: pronormFacts.leadTime, other: 'Quoted by the showroom per order' },
    ],
    choosePronorm: [
      'You want more than 260 front variants across lacquer, wood, glass, and stone looks.',
      'You want American-depth base cabinets as standard.',
      'You want an independent kitchen dealer who can plan Pronorm alongside your appliances and stone.',
    ],
    chooseOther: [
      'Bulthaup’s minimalist design language is exactly what your architect has drawn.',
      'You want the b2 workbench concept or b Solitaire furniture.',
    ],
    faqs: [
      { q: 'Does Pronorm cost less than Bulthaup?', a: 'Neither brand publishes a US price list. Typical installed Pronorm kitchens run $40,000 to $150,000+. The reliable comparison is the same floor plan quoted in writing by a Pronorm dealer and a bulthaup showroom.' },
      { q: 'Where are Pronorm and Bulthaup made?', a: 'Pronorm builds in Vlotho, Eastern Westphalia. Bulthaup builds in Aich, a district of Bodenkirchen in Lower Bavaria. Both are made in Germany.' },
      { q: 'Can I buy Bulthaup or Pronorm from any kitchen dealer?', a: 'No. Bulthaup is sold only in bulthaup showrooms and by authorized retailers. Pronorm is sold through authorized independent dealers with protected territories.' },
      { q: 'Does Pronorm offer American cabinet depths?', a: 'Yes. Pronorm ships base cabinets 625 mm deep on Y-line and X-line, and 615 mm deep on Proline128, as standard for US orders. The factory builds in millimeters.' },
    ],
    sources: [
      { label: 'bulthaup company history', url: 'https://bulthaup.com/en/company/history/' },
      { label: 'Bulthaup, Wikipedia (location, distribution)', url: 'https://en.wikipedia.org/wiki/Bulthaup' },
      { label: 'Bulthaup brand profile, Archello', url: 'https://archello.com/brand/bulthaup' },
      { label: 'Pronorm manufacturing history, KBzine', url: 'https://thekbzine.com/pages/17049/pronorm_announces_new_managing_directors_as_heinz_hachmeiser_retires/' },
    ],
  },
  {
    slug: 'pronorm-vs-eggersmann',
    brand: 'Eggersmann',
    title: 'Pronorm vs Eggersmann: German Kitchens Compared',
    description:
      'Pronorm vs Eggersmann for a US kitchen: bespoke luxury versus premium mid-range, product structure, American cabinet depths, and how to compare quotes.',
    summary:
      'Eggersmann is the oldest family-owned German kitchen brand and builds bespoke luxury cabinetry, sold in the US through eggersmann USA showrooms. Pronorm is a premium mid-range fitted kitchen from the same region, sold through independent dealers. Choose Eggersmann for bespoke stone and metal work and a brand showroom. Choose Pronorm for a German system kitchen at a lower ticket and at American cabinet depths.',
    rows: [
      { label: 'Company', pronorm: pronormFacts.founded, other: 'Founded 1908 by Wilhelm Eggersmann; describes itself as the oldest family-owned German kitchen brand' },
      { label: 'Made in', pronorm: pronormFacts.madeIn, other: 'Hiddenhausen, Eastern Westphalia, Germany' },
      { label: 'Product structure', pronorm: pronormFacts.lines, other: 'Bespoke kitchens plus home-living, wardrobe, and outdoor ranges through eggersmann USA' },
      { label: 'Cabinet depth for US rooms', pronorm: pronormFacts.depth, other: 'Ask the showroom which base and tall depths it orders for US appliances' },
      { label: 'Price position', pronorm: `${pronormFacts.price}; premium mid-range`, other: 'Sold as a luxury collection; no published US price list' },
      { label: 'Lead time', pronorm: pronormFacts.leadTime, other: 'Quoted by the showroom per order' },
    ],
    choosePronorm: [
      'You want German system engineering without a bespoke-luxury premium.',
      'You want American-depth base cabinets as standard.',
    ],
    chooseOther: [
      'You want bespoke fronts in stone, marble, or steel.',
      'You want one brand showroom to handle kitchen, wardrobes, and outdoor kitchen together.',
    ],
    faqs: [
      { q: 'Does Pronorm cost less than Eggersmann?', a: 'Generally yes. Pronorm is positioned in the premium mid-range, with typical installed kitchens at $40,000 to $150,000+. Eggersmann sells bespoke luxury cabinetry. Neither publishes a US price list, so compare written quotes on the same plan.' },
      { q: 'Are Pronorm and Eggersmann made near each other?', a: 'Yes. Pronorm builds in Vlotho and Eggersmann in Hiddenhausen. Both towns are in the Eastern Westphalia kitchen region.' },
      { q: 'Does Pronorm offer American cabinet depths?', a: 'Yes. Pronorm ships base cabinets 625 mm deep on Y-line and X-line, and 615 mm deep on Proline128, as standard for US orders. The factory builds in millimeters.' },
    ],
    sources: [
      { label: 'eggersmann company history', url: 'https://www.eggersmann.com/en/history.html' },
      { label: 'eggersmann company profile, Archilovers', url: 'https://www.archilovers.com/teams/724299/eggersmann-kuchen.html' },
      { label: 'eggersmann Orange County showroom, Aspire Design and Home', url: 'https://aspiremetro.com/?p=82960' },
      { label: 'eggersmann USA profile, Luxe Interiors + Design', url: 'https://luxesource.com/resources/eggersmann-weho/' },
      { label: 'Pronorm manufacturing history, KBzine', url: 'https://thekbzine.com/pages/17049/pronorm_announces_new_managing_directors_as_heinz_hachmeiser_retires/' },
    ],
  },
];
