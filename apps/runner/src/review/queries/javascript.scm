; Symbols of JavaScript.
(function_declaration name: (identifier) @name) @definition.function
(generator_function_declaration name: (identifier) @name) @definition.function
(class_declaration name: (identifier) @name) @definition.class
(method_definition name: (_) @name) @definition.method
(program (lexical_declaration (variable_declarator name: (identifier) @name)) @definition.const)
(program (variable_declaration (variable_declarator name: (identifier) @name)) @definition.const)
(program (export_statement (lexical_declaration (variable_declarator name: (identifier) @name)) @definition.const))
(program (expression_statement (call_expression function: (member_expression property: (property_identifier) @method) arguments: (arguments . (string (string_fragment) @name)))) @definition.route (#match? @method "^(get|post|put|patch|delete|all|route|on)$"))
