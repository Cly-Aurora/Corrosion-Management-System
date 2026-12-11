/* 跨域扩展点：功能模块注册，视图按需取用（替代 window 全局） */
const extensions = Object.create(null);

function define(name, fn) {
  extensions[name] = fn;
}

function use(name) {
  return extensions[name];
}

export { define, use };
