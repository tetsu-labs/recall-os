import { fsrs, createEmptyCard } from 'ts-fsrs';
window.recallSchedule = (previous, grade, now, retention) => {
  const scheduler = fsrs({request_retention: retention, enable_fuzz: false});
  const card = previous ? {...previous, due: new Date(previous.due), last_review: previous.last_review ? new Date(previous.last_review) : undefined} : createEmptyCard(now);
  return scheduler.next(card, now, grade).card;
};
