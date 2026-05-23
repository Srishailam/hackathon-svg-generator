export function parseModules(apiResponse) {
  const modules = [];
  const regex =
    /Module\s+(\d+):\s*([^\n]+?)\s+Functionalities:\s*([\s\S]*?)\s+Code:\s*([\s\S]*?\/\/\s*End of Code for Module \1)/gi;
  let match;
  while ((match = regex.exec(apiResponse)) !== null) {
    const [, moduleNumber, title, funcRaw, fullCodeBlock] = match;
    const functionalities = funcRaw
      .split('\n')
      .map((f) => f.replace(/^-/, '').trim())
      .filter(Boolean);
    const code = fullCodeBlock.replace(/\r\n/g, '\n');
    modules.push({
      module_number: Number(moduleNumber),
      module_title: title.trim(),
      functionalities,
      code,
    });
  }
  return modules;
}

export function debugParseModules(apiResponse) {
  const modules = [];
  const regex =
    /Module\s+(\d+):\s*([^\n]+?)\s+frontend_id:\s*([^\s]+)\s+Functionalities:\s*([\s\S]*?)\s+Code:\s*((?:\/\/ Code for Module \1[\s\S]*?\/\/ End of Code for Module \1))/gi;
  let match;
  while ((match = regex.exec(apiResponse)) !== null) {
    const [, moduleNumber, title, frontend_id, funcRaw, fullCodeBlock] = match;
    const functionalities = funcRaw
      .split('\n')
      .map((line) => line.replace(/^-/, '').trim())
      .filter(Boolean);
    modules.push({
      module_number: Number(moduleNumber),
      module_title: title.trim(),
      frontend_id: frontend_id.trim() === 'null' ? null : frontend_id.trim(),
      functionalities,
      code: fullCodeBlock.replace(/\r\n/g, '\n'),
    });
  }
  return modules;
}
