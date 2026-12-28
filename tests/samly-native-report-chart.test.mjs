import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import test from 'node:test';
import assert from 'node:assert/strict';
const source = await readFile(new URL('../native/ios/samly/SamlyReports.js', import.meta.url), 'utf8');
const context = { window: {}, Intl };
vm.runInNewContext(source, context);
const { readNumber, summarize } = context.window.SamlyReportMath;

test('P/L overview sums income credit rows and costs without losing the sign of a loss', () => {
  const result = summarize([{type:'income',amount:-100},{type:'income',amount:20},{type:'expense',amount:100},{type:'cogs',amount:5}]);
  assert.equal(result.revenue,80);
  assert.equal(result.costs,105);
  assert.equal(result.profit,-25);
});
test('all income accounts contribute to the overview, not only the first', () => {
  const result = summarize([{type:'income',amount:-95000.75},{type:'income',amount:-12000},{type:'expense',amount:20},{type:'expense',amount:40.25}]);
  assert.equal(result.revenue,107000.75);
  assert.equal(result.costs,60.25);
  assert.equal(result.profit,106940.5);
});
test('locale parsing handles grouping, negative values and European decimal commas', () => {
  assert.equal(readNumber('-95,000.75','en-US'),-95000.75);
  assert.equal(readNumber(new Intl.NumberFormat('de-AT', {minimumFractionDigits:2}).format(-95000.75),'de-AT'),-95000.75);
  assert.equal(readNumber('12\u202f000,00','fr-FR'),12000);
  assert.equal(readNumber('0.00','en-US'),0);
});
test('invalid amounts and unknown schemas fail instead of silently understating revenue', () => {
  assert.throws(()=>readNumber('-','en-US'));
  assert.throws(()=>readNumber('AED 100','en-US'));
  assert.throws(()=>summarize([{type:'income',amount:NaN}]));
  assert.throws(()=>summarize([{type:'asset',amount:100}]));
  assert.throws(()=>summarize([]));
});
