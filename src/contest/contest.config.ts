export const CONTEST = {
  id: 'dec-2026',
  title: 'Конкурс',
  /** Засчитываются заказы, созданные с этого момента (по Москве). */
  startsAt: new Date('2026-12-19T00:00:00+03:00'),
  /** null — конкурс идёт, пока не задана дата окончания. */
  endsAt: null as Date | null,
  requiredOrders: 4,
  /** Все заказы из раздела «Еда»: доставка, самовывоз, в зале. */
  orderTypes: ['FOOD', 'PICKUP', 'DINE_IN'],
  prizes: ['iPhone 18', 'Пылесос', 'Деньги'],
};
