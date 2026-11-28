import { mount } from 'svelte';
import './app.css';
import Gate from './lib/ui/Gate.svelte';

mount(Gate, { target: document.getElementById('app')! });
