import { load } from 'fudic:routes/ficha/[name]';
import { load as loadOf } from 'fudic:routes/ficha/de';
import { load as loadParts } from 'fudic:routes/ficha/partes';

load.handle((ctx) => ({ fichaForm: { name: String(ctx.params.name), tone: 'loud', box: { size: 7, key: 'secret' } } }));
loadParts.handle(() => ({ fichaForm: { name: 'Late', tone: 'loud', box: { size: 7, key: '' } }, late: Promise.resolve('here') }));
loadOf.handle(() => ({ name: 'Prop' }));
