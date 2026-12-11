/**
 * What `fudic` and `fudic --help` print (BUG-50 §6.1): where to start, what each command is for
 * in the user's words, the four words the rest of the help uses, and a way to the help of each
 * command. Options are not here: they belong to the command that takes them.
 */

import { VERSION } from '../version.js';

export const GENERAL_HELP = `fudic ${VERSION} — web apps from .fud components on Declarative Shadow DOM

Usage: fudic <command> [options]

Start
  new <name>                      create an app
  new <name> --workspace          create a workspace: several apps and libraries in one repo

Add to a project
  generate component <name>       a component in its own folder, with its unit test, spec and fixture
  generate page <route>           a page and its unit test
  generate layout <name>          a layout and its unit test
  generate app <name>             another app in the workspace
  generate lib <name>             a component library in the workspace
  generate guide                  every file of the style guide, to change (guide eject --all)
  generate service <name>         a service you can inject
  generate form <name>            a form and its unit test
  generate pipe <name>            a pipe: its contract, its implementation and its unit test
  generate middleware <name>      a middleware: its .fudapi and the halves it declares
  generate rule <name>            a validation rule: its .fudapi and its check
  generate style <name>           a global stylesheet of the project
  generate snippet <file> <name>  a snippet in a file of snippets, and its unit test
  generate spec <component|route> the .fudspec criteria of a component or a page and their fixture
  generate flow <name>            the .fudspec criteria of a flow between pages and its fixture
  generate term <kind> <name>     a step you can use in .fudspec criteria
  generate api <piece>            the server of a route or a component: its .fudapi and handler
  generate showcase [<library>]   a page per component that shows each case of its fixture
  generate error-page             the error page: an app's own, or the one a library offers its apps
  generate sw                     the Service Worker of an app: its sw.json and sw.headers
  add <module>                    an optional module (di, forms, http, i18n), a library of the workspace or a deploy target (cloudflare)

Run
  dev                             serve every app on one port, each under its base URL
  preview                         the same, with each app's build
  build                           build every app, or the one you are in, into its dist/
  deploy                          build and publish every app with "deploy" in its fudic.json
  test                            run the unit tests
  spec                            run the .fudspec criteria in a browser
  cert                            the certificate for localhost that dev and preview --https use

Maintain
  fmt [path…]                     format .fud, .fudspec and .fudapi files
  translate                       extract the texts to translate into src/locales/

Style guide
  guide list                      the pieces of the guide, and where each comes from
  guide eject [piece…]            copy pieces into the project to change them

History of a piece
  approve <piece>                 approve its criteria and props
  accept <piece> "<text>"         record that the client accepted it, and tag the commit
  history <piece>                 whether its approval and its last runs still hold

Words
  app         what you serve: it has pages and a base URL ("/", "/admin/")
  library     components your apps use; it is not served
  workspace   one repo with apps/ and libs/
  project     an app or a library; --project <name> picks one inside a workspace

Examples
  fudic new shop
  fudic new shop --workspace --app web
  fudic g lib ui
  fudic g component button --project ui

"fudic <command> --help" shows its options. g = generate. fudic --version prints the version.
`;
