import { createRoot } from 'react-dom/client';
import { nextTask } from './next-task';
import { askForFaces, findSystemFonts } from './opening-fonts';
import Home from './page';
import './fonts.css';
import './globals.css';

/** The page, after what its first layout needs of the fonts, each in a task of its own. */
async function open() {
  askForFaces();
  await nextTask();
  findSystemFonts('0', 'ui-monospace, monospace');
  await nextTask();
  findSystemFonts('中文');
  await nextTask();
  createRoot(document.getElementById('root')!).render(<Home opening />);
}
void open();
