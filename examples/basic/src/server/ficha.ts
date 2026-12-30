/** The two pages that edit a person: `load` fills the form in one, and brings the person in the other. */

import { inject } from '@fudic/di';
import { redirect } from '@fudic/http';
import { load as loadForm, save as saveForm } from 'fudic:routes/usuarios/[id]';
import { load as loadPerson, save as savePerson } from 'fudic:routes/usuarios/[id]/datos';
import { Users } from '../services/users';

loadForm.handle((ctx) => ({ fichaForm: inject(Users).get(Number(ctx.params.id)) }));

loadPerson.handle((ctx) => ({ person: inject(Users).get(Number(ctx.params.id)) }));

saveForm.handle((ctx) => {
  inject(Users).update(Number(ctx.params.id), ctx.form.$value());
  throw redirect('/usuarios');
});

savePerson.handle((ctx) => {
  inject(Users).update(Number(ctx.params.id), ctx.form.$value());
  throw redirect('/usuarios');
});
