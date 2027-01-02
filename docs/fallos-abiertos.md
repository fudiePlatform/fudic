# Fallos abiertos

Los que han salido haciendo otra cosa. Cada uno lo arregla una sesión corta, con su prueba y su PR, que borra su entrada.
Una entrada dice qué pasa, la causa si se sabe, y cómo provocarlo.

## Los criterios de `@fudic/ui` solo se pasan en Chrome

- **Qué pasa:** `close` no los mira en Firefox ni en WebKit, y sus fallos salen de uno en uno, en mitad de otro trabajo.
- **Qué hay que hacer:** pasarlos en los tres en GitHub, y arreglar juntos los que salgan. Desde el PR 34 la herramienta ya no falla en falso.
- **Cómo provocarlo:** en `packages/ui`, `node node_modules/@fudic/workbench/dist/bin.js run <fichero.fudspec> --browser firefox`.

## Nada impide subir en rojo

- **Qué pasa:** el 2027-01-02 se subieron dos commits con pruebas en rojo.
- **Qué hay que hacer:** un control antes de cada push, con los tipos y las pruebas de lo tocado. En menos de un minuto, o nadie lo usará.
