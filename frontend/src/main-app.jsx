import { createRoot } from 'react-dom/client';
import './index.css';
import App from './app/App';
import { applyTextSize, savedTextSize } from './lib/textSize';

applyTextSize(savedTextSize(), false); // ก่อนวาดหน้า จะได้ไม่กระพริบ

createRoot(document.getElementById('root')).render(<App />);
