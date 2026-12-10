import { load } from 'fudic:routes/books';
import { allBooks, bestseller } from '../books';

load.handle(async () => ({ books: await allBooks(), bestseller: bestseller() }));
