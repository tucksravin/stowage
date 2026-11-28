import { mount } from 'svelte';
import './app.css';
import App from './App.svelte';
import { deviceStore } from './lib/store';
import { AppState } from './lib/ui/state.svelte';

const app = new AppState(deviceStore());
void app.start();

mount(App, { target: document.getElementById('app')!, props: { app } });
