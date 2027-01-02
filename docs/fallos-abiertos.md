# Fallos abiertos

Los que han salido haciendo otra cosa. Cada uno lo arregla una sesión corta, con su prueba y su PR, que borra su entrada.
Una entrada dice qué pasa, la causa si se sabe, y cómo provocarlo.

## Nada impide subir en rojo

- **Qué pasa:** el 2027-01-02 se subieron dos commits con pruebas en rojo.
- **Qué hay que hacer:** un control antes de cada push, con los tipos y las pruebas de lo tocado. En menos de un minuto, o nadie lo usará.

## Una hoja compartida caduca las firmas aunque no cambie nada a la vista

- **Qué pasa:** el 2027-01-02, dos líneas de CSS obligaron a reabrir, firmar y cerrar 15 componentes. Sus 169 fotos eran idénticas.
- **Causa:** el aspecto aprobado se ata a los ficheros (`packages/mcp/src/look-hash.ts`), y no a lo que se ve.
- **Qué hay que hacer:** si `fudic_look` da todas las fotos iguales, el aspecto aprobado sigue valiendo, sin reabrir ni firmar.
- **Cómo provocarlo:** cambiar un selector de `packages/ui/src/styles/field.css` por otro igual, y pasar `src/library.test.ts`.
