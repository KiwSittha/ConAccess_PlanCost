import { createRoot } from 'react-dom/client';
import './index.css';
import Login from './login/Login';
import { applyTextSize, savedTextSize } from './lib/textSize';

applyTextSize(savedTextSize(), false);

createRoot(document.getElementById('root')).render(<Login />);
