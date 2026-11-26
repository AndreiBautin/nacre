import './ui/theme.css';
if (new URL(location.href).searchParams.has('playground')) {
  void import('./ui/playground');
} else {
  void import('./ui/app');
}
