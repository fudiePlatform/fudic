import { aliasTaken } from 'fudic:rules/alias-taken';

const taken = ['admin', 'ada', 'grace'];

aliasTaken.check(async (value) => {
  await new Promise((resolve) => setTimeout(resolve, 1000));
  return !taken.includes(value);
});
