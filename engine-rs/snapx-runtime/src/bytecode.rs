//! 字节码序列化与反序列化

use crate::thread::Instruction;

/// 将指令序列序列化为字节码
pub fn serialize_instructions(instructions: &[Instruction]) -> Vec<u8> {
    bincode::serialize(instructions).expect("Failed to serialize instructions")
}

/// 从字节码反序列化为指令序列
pub fn deserialize_instructions(bytecode: &[u8]) -> Vec<Instruction> {
    bincode::deserialize(bytecode).expect("Failed to deserialize bytecode")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::value::Value;

    #[test]
    fn test_serialize_deserialize() {
        let instructions = vec![
            Instruction::PushConst(Value::Number(42.0)),
            Instruction::PushConst(Value::String("Hello".to_string())),
            Instruction::Add,
            Instruction::StoreVar("x".to_string()),
        ];

        let bytecode = serialize_instructions(&instructions);
        let decoded = deserialize_instructions(&bytecode);

        assert_eq!(instructions.len(), decoded.len());
    }
}
