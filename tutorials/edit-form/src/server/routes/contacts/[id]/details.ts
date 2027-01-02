import { redirect } from '@fudic/http';
import { load, save } from 'fudic:routes/contacts/[id]/details';
import { findContact } from '../../../contacts';

load.handle((ctx) => ({ contact: findContact(ctx.params.id) }));

save.handle((ctx) => {
  Object.assign(findContact(ctx.params.id), ctx.form.$value());
  throw redirect('/');
});
