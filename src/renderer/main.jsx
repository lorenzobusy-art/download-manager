import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import FloatBar from './FloatBar.jsx';
import './styles.css';

// La stessa pagina serve la finestra principale e la barra fluttuante.
const View = window.location.hash === '#float' ? FloatBar : App;

createRoot(document.getElementById('root')).render(<View />);
