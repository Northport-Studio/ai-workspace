; Blocks of HCL (Terraform): `variable "x"`, `resource "aws_x" "y"`, and the blocks inside them one level down.
(config_file (body (block (identifier) @name) @definition.block))
(config_file (body (block (body (block (identifier) @name) @definition.block))))
(config_file (body (attribute (identifier) @name) @definition.attribute))
