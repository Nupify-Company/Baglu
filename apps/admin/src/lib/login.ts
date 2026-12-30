import isEmail from 'validator/lib/isEmail.js';

export function validateLogin(email: string, password: string) {
  return {
    email:
      Array.from(email).length <= 255 && isEmail(email)
        ? undefined
        : 'Informe um e-mail válido de até 255 caracteres.',
    password: !password
      ? 'Informe sua senha.'
      : Array.from(password).length > 128
        ? 'A senha deve ter até 128 caracteres.'
        : undefined,
  };
}

export function loginError(status: number) {
  switch (status) {
    case 400:
      return 'Confira o e-mail e a senha informados.';
    case 401:
      return 'E-mail ou senha inválidos.';
    case 403:
      return 'Acesso recusado. Verifique o endereço do painel.';
    case 429:
      return 'Muitas tentativas. Aguarde um minuto e tente novamente.';
    default:
      return 'Não foi possível entrar. Tente novamente em instantes.';
  }
}
