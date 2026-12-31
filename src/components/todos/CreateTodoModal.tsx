import { tr } from '../../utils/tr.ts'
import React, { useRef, useState } from 'react';
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Button
} from '@mui/material';
import { notifyError } from '../../utils/notify';
import TodoFormFields from './TodoFormFields';
import { todoSchema, extractValidationErrors } from '../../validators/todoValidation';
import { getTodoTagSuggestions } from '../../api/todoAPI';
import { getMessages } from '../../utils/i18n'

interface CreateTodoModalProps {
  open: boolean
  onExited?: () => void
  todo?: any
  onChange?: (...args: any[]) => void
  onSubmit?: (...args: any[]) => unknown
  onCancel?: () => void
}

const CreateTodoModal = ({ open, onExited, todo, onChange, onSubmit, onCancel }: CreateTodoModalProps) => {
  // 提交成功后父组件会立刻清空草稿，淡出的这一小段继续显示关掉前的内容
  const shownTodo = useRef(todo);
  if (open) shownTodo.current = todo;
  const formRef = useRef(null);
  const submitting = useRef(false);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState({});
  const { todo: { dialog: todoDialog } } = getMessages();

  const handleFieldChange = (nextValue, meta) => {
    onChange(nextValue);
    if (meta?.fields?.length) {
      setErrors((prev) => {
        const nextErrors = { ...prev };
        meta.fields.forEach((field) => {
          if (field) {
            delete nextErrors[field];
          }
        });
        return nextErrors;
      });
    }
  };

  const handleSubmit = async () => {
    if (submitting.current) return;
    submitting.current = true; setSaving(true);
    try {
      const snapshot = await formRef.current?.getValue() || todo;
      await todoSchema.validate(snapshot, { abortEarly: false });
      setErrors({});
      await onSubmit(snapshot);
    } catch (error) {
      if (error.name === 'ValidationError') {
        setErrors(extractValidationErrors(error));
      } else {
        notifyError(error.message || tr('创建待办失败'));
      }
    } finally { submitting.current = false; setSaving(false); }
  };

  const handleCancel = () => {
    setErrors({});
    onCancel();
  };

  return (
    <Dialog open={open} onClose={saving ? undefined : handleCancel} TransitionProps={{ onExited }} maxWidth="sm" fullWidth>
      <DialogTitle>{todoDialog.createTitle}</DialogTitle>
      <DialogContent>
        <TodoFormFields
          ref={formRef}
          value={shownTodo.current}
          onChange={handleFieldChange}
          mode="create"
          onSubmit={handleSubmit}
          errors={errors}
          getTagSuggestions={getTodoTagSuggestions}
        />
      </DialogContent>
      <DialogActions>
        <Button disabled={saving} onClick={handleCancel}>
          {todoDialog.cancel}
        </Button>
        <Button disabled={saving} onClick={handleSubmit} variant="contained">
          {todoDialog.create}
        </Button>
      </DialogActions>
    </Dialog>
  );
};

export default CreateTodoModal;